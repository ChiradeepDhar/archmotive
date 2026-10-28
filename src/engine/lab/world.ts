// The lab world: everything a repository's service touches, owned by the host. A database with
// unique constraints and optimistic transactions, named queues, a payment provider that sends
// (and retries) webhooks, outgoing email, logs and simulated time. Checks read these records
// directly, so nothing the repository's code reports about itself decides a result.
import type { LabDbChange, LabEmail, LabError, LabLog } from "./types";

export type Row = Record<string, unknown>;
type Where = Record<string, unknown> | null;

interface Stored {
  row: Row;
  v: number;
}

interface TxWrite {
  table: string;
  id: string;
  /** Version when the transaction first touched the row; -1 when it did not exist. */
  base: number;
  after: Row | null;
}

export interface QueueMessage {
  id: string;
  queue: string;
  payload: unknown;
  key?: string;
  attempts: number;
  state: "ready" | "inflight" | "done" | "dead";
  dueAt: number;
  /** Deliveries still running, with when each one's visibility runs out. */
  running: { taskId: number; visibleUntil: number }[];
  lastError?: string;
}

export interface QueueOptions {
  maxAttempts: number;
  backoffMs: number;
  visibilityMs: number;
  concurrency: number;
}

export const DEFAULT_QUEUE: QueueOptions = { maxAttempts: 5, backoffMs: 1000, visibilityMs: 30_000, concurrency: 1 };

export interface PaymentIntent {
  id: string;
  amount: number;
  currency: string;
  reference: string;
  status: "requires_payment" | "succeeded" | "failed" | "refunded" | "canceled";
  createdAt: number;
  idempotencyKey?: string;
  refunded: number;
}

export interface ProviderEvent {
  id: string;
  type: string;
  created: number;
  data: Record<string, unknown>;
}

export interface WebhookDelivery {
  eventId: string;
  attempt: number;
  dueAt: number;
  state: "scheduled" | "inflight" | "acked" | "rejected" | "timed_out";
  taskId?: number;
  startedAt?: number;
  status?: number;
}

export interface ProviderSettings {
  /** How long the provider waits for a 2xx before treating the delivery as failed. */
  webhookTimeoutMs: number;
  /** Delay before the first delivery after an event. */
  webhookDelayMs: number;
  /** Delays before each retry. */
  retryDelaysMs: number[];
  /** Deliver every event twice, as at-least-once providers sometimes do. */
  duplicateDeliveries: boolean;
}

export class SimFailure extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly errorName = "Error",
  ) {
    super(message);
  }
  info(): LabError {
    return { name: this.errorName, message: this.message, code: this.code };
  }
}

const json = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

function matches(row: Row, where: Where): boolean {
  if (!where) return true;
  return Object.entries(where).every(([k, want]) => {
    const have = row[k];
    if (want && typeof want === "object" && !Array.isArray(want)) {
      const w = want as Record<string, unknown>;
      if ("in" in w && !(w.in as unknown[]).some((x) => Object.is(x, have))) return false;
      if ("ne" in w && Object.is(w.ne, have)) return false;
      if ("lt" in w && !((have as number) < (w.lt as number))) return false;
      if ("lte" in w && !((have as number) <= (w.lte as number))) return false;
      if ("gt" in w && !((have as number) > (w.gt as number))) return false;
      if ("gte" in w && !((have as number) >= (w.gte as number))) return false;
      if ("isNull" in w && (have === null || have === undefined) !== !!w.isNull) return false;
      return true;
    }
    return Object.is(have ?? null, want ?? null);
  });
}

export class LabWorld {
  clock: number;
  private counters = new Map<string, number>();
  private tables = new Map<string, Map<string, Stored>>();
  private uniques = new Map<string, string[][]>();
  private txs = new Map<number, Map<string, TxWrite>>();
  private nextTx = 1;
  changes: LabDbChange[] = [];
  readonly queues = new Map<string, QueueMessage[]>();
  private queueKeys = new Set<string>();
  readonly intents = new Map<string, PaymentIntent>();
  private intentKeys = new Map<string, string>();
  private refundKeys = new Map<string, { id: string; amount: number }>();
  readonly events = new Map<string, ProviderEvent>();
  readonly deliveries: WebhookDelivery[] = [];
  readonly provider: ProviderSettings = { webhookTimeoutMs: 3000, webhookDelayMs: 500, retryDelaysMs: [5000, 30_000, 120_000, 600_000], duplicateDeliveries: false };
  emails: LabEmail[] = [];
  /** The next n email sends fail, as if the provider were down. */
  emailFailures = 0;
  logs: LabLog[] = [];
  logsTruncated = false;
  config: Record<string, unknown>;

  constructor(
    readonly seed: number,
    start: number,
    env: Record<string, unknown> = {},
    private readonly limits = { maxLogLines: 2000, maxRows: 20000 },
  ) {
    this.clock = start;
    this.config = { __emailLatencyMs: 150, __providerLatencyMs: 300, ...env };
  }

  nextId(prefix: string): string {
    const n = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, n);
    return `${prefix}_${n}`;
  }

  log(level: LabLog["level"], text: string) {
    if (this.logs.length >= this.limits.maxLogLines) {
      this.logsTruncated = true;
      return;
    }
    this.logs.push({ at: this.clock, level, text: text.slice(0, 2000) });
  }

  // ------------------------------------------------------------------ database
  define(table: string, opts: { unique?: string[][] }) {
    if (!this.tables.has(table)) this.tables.set(table, new Map());
    const existing = this.uniques.get(table) ?? [];
    for (const cols of opts.unique ?? []) if (!existing.some((c) => c.join() === cols.join())) existing.push([...cols]);
    this.uniques.set(table, existing);
  }

  private table(name: string): Map<string, Stored> {
    let t = this.tables.get(name);
    if (!t) this.tables.set(name, (t = new Map()));
    return t;
  }

  private tx(id: number | null): Map<string, TxWrite> | null {
    if (id === null || id === undefined) return null;
    const t = this.txs.get(id);
    if (!t) throw new SimFailure("This transaction has already finished", "25P01", "TransactionError");
    return t;
  }

  /** Rows as one transaction (or nobody) sees them. */
  private view(table: string, tx: Map<string, TxWrite> | null): Map<string, Row> {
    const out = new Map<string, Row>();
    for (const [id, s] of this.table(table)) out.set(id, s.row);
    if (tx) for (const w of tx.values()) if (w.table === table) (w.after ? out.set(w.id, w.after) : out.delete(w.id));
    return out;
  }

  private checkUnique(table: string, rows: Map<string, Row>, row: Row, id: string) {
    for (const cols of this.uniques.get(table) ?? []) {
      if (cols.some((c) => row[c] === undefined || row[c] === null)) continue;
      for (const [otherId, other] of rows) {
        if (otherId !== id && cols.every((c) => Object.is(other[c], row[c]))) {
          throw new SimFailure(`duplicate key value violates unique constraint "${table}_${cols.join("_")}_key"`, "23505", "UniqueViolationError");
        }
      }
    }
  }

  private write(table: string, id: string, after: Row | null, tx: Map<string, TxWrite> | null) {
    if (tx) {
      const key = `${table}\u0000${id}`;
      const prev = tx.get(key);
      tx.set(key, { table, id, base: prev ? prev.base : (this.table(table).get(id)?.v ?? -1), after });
      return;
    }
    this.apply(table, id, after);
  }

  private apply(table: string, id: string, after: Row | null) {
    const t = this.table(table);
    const before = t.get(id);
    if (after) {
      if (!before && t.size >= this.limits.maxRows) throw new SimFailure(`Table ${table} is full (${this.limits.maxRows} rows in the lab database)`, "53100");
      t.set(id, { row: after, v: (before?.v ?? 0) + 1 });
    } else t.delete(id);
    this.changes.push({ at: this.clock, table, id, before: before ? json(before.row) : null, after: after ? json(after) : null });
  }

  begin(): number {
    const id = this.nextTx++;
    this.txs.set(id, new Map());
    return id;
  }

  commit(id: number) {
    const tx = this.tx(id)!;
    this.txs.delete(id);
    for (const w of tx.values()) {
      if ((this.table(w.table).get(w.id)?.v ?? -1) !== w.base) {
        throw new SimFailure(`could not serialize access due to a concurrent update on ${w.table} ${w.id}`, "40001", "SerializationError");
      }
    }
    for (const w of tx.values()) if (w.after) this.checkUnique(w.table, this.view(w.table, tx), w.after, w.id);
    for (const w of tx.values()) this.apply(w.table, w.id, w.after);
  }

  rollback(id: number) {
    this.txs.delete(id);
  }

  insert(table: string, input: Row, txId: number | null): Row {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new SimFailure("insert needs a row object", "22023", "TypeError");
    const tx = this.tx(txId);
    const id = input.id === undefined || input.id === null ? this.nextId(table.replace(/s$/, "").slice(0, 12)) : String(input.id);
    const row = { ...json(input), id };
    const rows = this.view(table, tx);
    if (rows.has(id)) throw new SimFailure(`duplicate key value violates unique constraint "${table}_pkey"`, "23505", "UniqueViolationError");
    this.checkUnique(table, rows, row, id);
    this.write(table, id, row, tx);
    return json(row);
  }

  get(table: string, id: string, txId: number | null): Row | null {
    const row = this.view(table, this.tx(txId)).get(String(id));
    return row ? json(row) : null;
  }

  find(table: string, where: Where, opts: { orderBy?: string; desc?: boolean; limit?: number; offset?: number } | null, txId: number | null): Row[] {
    let rows = [...this.view(table, this.tx(txId)).values()].filter((r) => matches(r, where));
    if (opts?.orderBy) {
      const k = opts.orderBy;
      rows.sort((a, b) => ((a[k] as number) < (b[k] as number) ? -1 : (a[k] as number) > (b[k] as number) ? 1 : 0) * (opts.desc ? -1 : 1));
    }
    if (opts?.offset) rows = rows.slice(opts.offset);
    if (opts?.limit !== undefined) rows = rows.slice(0, opts.limit);
    return json(rows);
  }

  count(table: string, where: Where, txId: number | null): number {
    return [...this.view(table, this.tx(txId)).values()].filter((r) => matches(r, where)).length;
  }

  /** Updates the row only if it still matches `where`: the lab's `UPDATE … WHERE …`. Null when nothing changed. */
  update(table: string, id: string, patch: Row, opts: { where?: Where } | null, txId: number | null): Row | null {
    const tx = this.tx(txId);
    const rows = this.view(table, tx);
    const cur = rows.get(String(id));
    if (!cur || !matches(cur, opts?.where ?? null)) return null;
    const next = { ...cur, ...json(patch), id: cur.id };
    this.checkUnique(table, rows, next, String(id));
    this.write(table, String(id), next, tx);
    return json(next);
  }

  delete(table: string, id: string, opts: { where?: Where } | null, txId: number | null): boolean {
    const tx = this.tx(txId);
    const cur = this.view(table, tx).get(String(id));
    if (!cur || !matches(cur, opts?.where ?? null)) return false;
    this.write(table, String(id), null, tx);
    return true;
  }

  /** All rows of a table as committed, for checks, fixtures and the database view. */
  rows(table: string, where: Where = null): Row[] {
    return json([...this.table(table).values()].map((s) => s.row).filter((r) => matches(r, where)));
  }

  tableNames(): string[] {
    return [...this.tables.keys()].sort();
  }

  // ------------------------------------------------------------------ queues
  send(queue: string, payload: unknown, opts: { delayMs?: number; key?: string } | null): string | null {
    if (opts?.key) {
      const k = `${queue}\u0000${opts.key}`;
      if (this.queueKeys.has(k)) return null;
      this.queueKeys.add(k);
    }
    const msg: QueueMessage = { id: this.nextId("msg"), queue, payload: json(payload), key: opts?.key, attempts: 0, state: "ready", dueAt: this.clock + Math.max(0, opts?.delayMs ?? 0), running: [] };
    let list = this.queues.get(queue);
    if (!list) this.queues.set(queue, (list = []));
    list.push(msg);
    return msg.id;
  }

  queueStats(queue: string) {
    const list = this.queues.get(queue) ?? [];
    const n = (s: QueueMessage["state"]) => list.filter((m) => m.state === s).length;
    return { ready: n("ready"), inflight: n("inflight"), done: n("done"), dead: n("dead") };
  }

  // ------------------------------------------------------------------ payment provider
  createIntent(input: { amount?: unknown; currency?: unknown; reference?: unknown; idempotencyKey?: unknown }): PaymentIntent {
    const amount = Number(input?.amount);
    if (!Number.isInteger(amount) || amount <= 0) throw new SimFailure("amount must be a positive integer in minor units", "invalid_amount", "ProviderError");
    const key = input.idempotencyKey ? String(input.idempotencyKey) : undefined;
    if (key && this.intentKeys.has(key)) return json(this.intents.get(this.intentKeys.get(key)!)!);
    const intent: PaymentIntent = { id: this.nextId("pi"), amount, currency: String(input.currency ?? "gbp"), reference: String(input.reference ?? ""), status: "requires_payment", createdAt: this.clock, idempotencyKey: key, refunded: 0 };
    this.intents.set(intent.id, intent);
    if (key) this.intentKeys.set(key, intent.id);
    return json(intent);
  }

  getIntent(id: string): PaymentIntent {
    const i = this.intents.get(id);
    if (!i) throw new SimFailure(`No such payment intent: ${id}`, "resource_missing", "ProviderError");
    return json(i);
  }

  /** Cancels an unpaid intent, so the customer can no longer pay it. */
  cancelIntent(id: string): PaymentIntent {
    const i = this.intents.get(id);
    if (!i) throw new SimFailure(`No such payment intent: ${id}`, "resource_missing", "ProviderError");
    if (i.status === "requires_payment") i.status = "canceled";
    return json(i);
  }

  refund(intentId: string, input: { amount?: unknown; idempotencyKey?: unknown }): { id: string; amount: number } {
    const key = input?.idempotencyKey ? `${intentId}:${input.idempotencyKey}` : null;
    if (key && this.refundKeys.has(key)) return { ...this.refundKeys.get(key)! };
    const i = this.intents.get(intentId);
    if (!i) throw new SimFailure(`No such payment intent: ${intentId}`, "resource_missing", "ProviderError");
    if (i.status !== "succeeded" && i.status !== "refunded") throw new SimFailure("Only a succeeded payment can be refunded", "invalid_state", "ProviderError");
    const amount = input?.amount === undefined ? i.amount - i.refunded : Number(input.amount);
    if (!(amount > 0) || i.refunded + amount > i.amount) throw new SimFailure("Refund exceeds the amount paid", "amount_too_large", "ProviderError");
    i.refunded += amount;
    if (i.refunded === i.amount) i.status = "refunded";
    this.event("charge.refunded", { intentId: i.id, reference: i.reference, amount });
    const r = { id: this.nextId("re"), amount };
    if (key) this.refundKeys.set(key, r);
    return { ...r };
  }

  /** The customer pays (or fails to): the provider records it and sends a webhook. */
  settle(intentId: string, outcome: "succeeded" | "failed"): ProviderEvent {
    const i = this.intents.get(intentId);
    if (!i) throw new SimFailure(`No such payment intent: ${intentId}`, "resource_missing", "ProviderError");
    if (i.status !== "requires_payment") throw new SimFailure(`Payment intent ${intentId} is ${i.status}; it cannot be paid now`, "invalid_state", "ProviderError");
    i.status = outcome;
    return this.event(outcome === "succeeded" ? "payment.succeeded" : "payment.failed", { intentId: i.id, reference: i.reference, amount: i.amount, currency: i.currency });
  }

  private event(type: string, data: Record<string, unknown>): ProviderEvent {
    const e: ProviderEvent = { id: this.nextId("evt"), type, created: this.clock, data };
    this.events.set(e.id, e);
    this.schedule(e.id, 1, this.clock + this.provider.webhookDelayMs);
    if (this.provider.duplicateDeliveries) this.schedule(e.id, 1, this.clock + this.provider.webhookDelayMs + 1);
    return json(e);
  }

  schedule(eventId: string, attempt: number, dueAt: number) {
    if (!this.events.has(eventId)) throw new SimFailure(`No such event: ${eventId}`, "resource_missing", "ProviderError");
    this.deliveries.push({ eventId, attempt, dueAt, state: "scheduled" });
  }

  /** The value the provider puts in `x-provider-signature`. */
  signature(body: unknown): string {
    return sha256(`whsec_lab:${JSON.stringify(body)}`);
  }

  // ------------------------------------------------------------------ email
  sendEmail(input: { to?: unknown; template?: unknown; subject?: unknown; data?: unknown; key?: unknown }): { id: string } {
    if (this.emailFailures > 0) {
      this.emailFailures--;
      throw new SimFailure("Email provider unavailable (503)", "EMAIL_UNAVAILABLE", "EmailError");
    }
    if (!input?.to || !input.template) throw new SimFailure("An email needs `to` and `template`", "invalid_email", "EmailError");
    const e: LabEmail = { id: this.nextId("em"), at: this.clock, to: String(input.to), template: String(input.template), subject: input.subject === undefined ? undefined : String(input.subject), data: json(input.data), key: input.key === undefined ? undefined : String(input.key) };
    this.emails.push(e);
    return { id: e.id };
  }
}

// ------------------------------------------------------------------ SHA-256 (synchronous, for node:crypto and signatures)
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const len = bytes.length;
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 4, len * 8);
  view.setUint32(padded.length - 8, Math.floor((len * 8) / 2 ** 32));
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += hh;
  }
  return [...h].map((x) => x.toString(16).padStart(8, "0")).join("");
}
