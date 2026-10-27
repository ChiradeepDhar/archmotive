import type {
  BuiltScenario,
  Capability,
  DbState,
  Effect,
  EffectKind,
  FaultRule,
  RunLimits,
  StepRecord,
} from "./types";

/** A simulated dependency rejected the call; surfaces as an exception inside user code. */
export class ServiceError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The run broke a resource limit; the runner aborts. */
export class LimitError extends Error {
  constructor(
    public kind: "output" | "events" | "storage",
    message: string,
  ) {
    super(message);
  }
}

const TABLE_RE = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function bad(message: string): never {
  throw new ServiceError("INVALID_ARGUMENT", message);
}

/**
 * The simulated environment that user code can reach through `ctx`.
 * It lives on the host side of the QuickJS boundary, so user code can only change it
 * through the operations below.
 */
export class SimWorld {
  db: DbState;
  clock: number;
  effects: Effect[] = [];
  abort: LimitError | null = null;
  logsTruncated = false;

  private cache = new Map<string, { value: unknown; expiresAt: number | null }>();
  private keys: Record<EffectKind, Map<string, unknown>> = {
    email: new Map(),
    ledger: new Map(),
    refund: new Map(),
  };
  private counters: Record<string, number> = {};
  private tx: DbState | null = null;
  private txChangeStart = 0;
  private current: StepRecord | null = null;
  private faultCalls = new Map<FaultRule, number>();
  private logLines = 0;
  private recordCount = 0;

  constructor(
    private built: BuiltScenario,
    private limits: RunLimits,
  ) {
    this.db = JSON.parse(JSON.stringify(built.seedState));
    this.clock = built.startTime;
    for (const table of Object.values(this.db)) this.recordCount += Object.keys(table).length;
  }

  beginStep(rec: StepRecord) {
    this.current = rec;
    this.faultCalls.clear();
  }

  endStep() {
    if (this.tx) {
      this.rollback();
      this.log("warn", "A transaction was still open when the handler finished; it was rolled back.");
    }
    this.current = null;
  }

  /** Entry point for every call from user code. Returns a JSON envelope. */
  dispatch(op: string, argsJson: string): string {
    try {
      const args = JSON.parse(argsJson) as unknown[];
      const value = this.run(op, Array.isArray(args) ? args : []);
      return JSON.stringify({ ok: true, value: value === undefined ? null : value });
    } catch (e) {
      if (e instanceof LimitError) {
        this.abort = e;
        return JSON.stringify({ ok: false, error: { code: "LIMIT", message: e.message } });
      }
      if (e instanceof ServiceError)
        return JSON.stringify({ ok: false, error: { code: e.code, message: e.message } });
      return JSON.stringify({
        ok: false,
        error: { code: "INVALID_ARGUMENT", message: e instanceof Error ? e.message : String(e) },
      });
    }
  }

  private run(op: string, a: unknown[]): unknown {
    switch (op) {
      case "db.get":
        return this.dbGet(a[0], a[1]);
      case "db.list":
        return this.dbList(a[0], a[1]);
      case "db.put":
        return this.dbPut(a[0], a[1], a[2]);
      case "db.delete":
        return this.dbDelete(a[0], a[1]);
      case "db.begin":
        if (this.tx) bad("Nested transactions are not supported.");
        this.tx = Object.fromEntries(Object.entries(this.db).map(([t, rows]) => [t, { ...rows }]));
        this.txChangeStart = this.current?.dbChanges.length ?? 0;
        return null;
      case "db.commit":
        if (!this.tx) bad("No transaction is open.");
        this.tx = null;
        return null;
      case "db.rollback":
        if (this.tx) this.rollback();
        return null;
      case "email.send":
        return this.email(a[0]);
      case "ledger.post":
        return this.ledger(a[0]);
      case "payments.refund":
        return this.refund(a[0]);
      case "cache.get":
        return this.cacheGet(a[0]);
      case "cache.set":
        return this.cacheSet(a[0], a[1], a[2]);
      case "cache.delete":
        return this.cacheDelete(a[0]);
      case "clock.now":
        return this.clock;
      case "ids.next": {
        const prefix = typeof a[0] === "string" && /^[a-z][a-z0-9]{0,11}$/i.test(a[0]) ? a[0] : "id";
        this.counters[prefix] = (this.counters[prefix] ?? 0) + 1;
        return `${prefix}_${this.counters[prefix]}`;
      }
      case "log":
        this.log(a[0] === "warn" || a[0] === "error" ? a[0] : "info", String(a[1] ?? ""));
        return null;
      default:
        bad(`Unknown operation ${op}`);
    }
  }

  private rollback() {
    if (!this.tx) return;
    this.db = this.tx;
    this.tx = null;
    if (this.current) {
      for (let i = this.txChangeStart; i < this.current.dbChanges.length; i++)
        this.current.dbChanges[i].rolledBack = true;
    }
    this.recordCount = Object.values(this.db).reduce((n, t) => n + Object.keys(t).length, 0);
  }

  private fault(cap: Capability) {
    const rec = this.current;
    if (!rec) return;
    for (const f of this.built.faults) {
      if (f.capability !== cap || f.stepId !== rec.stepId) continue;
      if (f.attempt !== undefined && f.attempt !== rec.attempt) continue;
      const n = (this.faultCalls.get(f) ?? 0) + 1;
      this.faultCalls.set(f, n);
      if (f.call === undefined || f.call === n) {
        rec.faultsInjected.push(`${cap}: ${f.message}`);
        throw new ServiceError(f.code, f.message);
      }
    }
  }

  private table(t: unknown): string {
    if (typeof t !== "string" || !TABLE_RE.test(t))
      bad(`Table names must be strings like "reservations" (got ${JSON.stringify(t)}).`);
    return t;
  }

  private id(id: unknown): string {
    if (typeof id === "number" && Number.isFinite(id)) return String(id);
    if (typeof id !== "string" || id.length === 0 || id.length > 120)
      bad(`Record ids must be non-empty strings (got ${JSON.stringify(id)}).`);
    return id;
  }

  private ops() {
    return this.current?.ops ?? { dbReads: 0, dbWrites: 0, cacheHits: 0, cacheMisses: 0 };
  }

  private dbGet(t: unknown, id: unknown) {
    const table = this.table(t);
    const key = this.id(id);
    this.ops().dbReads++;
    this.fault("db.get");
    return this.db[table]?.[key] ?? null;
  }

  private dbList(t: unknown, where: unknown) {
    const table = this.table(t);
    if (where !== null && where !== undefined && !isPlainObject(where))
      bad("db.list filters must be an object of field values, for example { slotId: 'slot_1' }.");
    this.ops().dbReads++;
    this.fault("db.list");
    const rows = Object.keys(this.db[table] ?? {})
      .sort()
      .map((k) => this.db[table][k] as Record<string, unknown>);
    if (!where) return rows;
    const entries = Object.entries(where);
    return rows.filter((r) => isPlainObject(r) && entries.every(([k, v]) => r[k] === v));
  }

  private dbPut(t: unknown, id: unknown, record: unknown) {
    const table = this.table(t);
    const key = this.id(id);
    if (!isPlainObject(record)) bad("db.put records must be plain objects.");
    const size = JSON.stringify(record).length;
    if (size > this.limits.maxRecordBytes)
      bad(`Record is ${size} bytes; the simulator stores at most ${this.limits.maxRecordBytes} bytes per record.`);
    this.ops().dbWrites++;
    this.fault("db.put");
    const rows = (this.db[table] ??= {});
    const before = rows[key] ?? null;
    if (before === null) {
      if (Object.keys(this.db).length > 24) throw new LimitError("storage", "The simulated database allows at most 24 tables.");
      if (++this.recordCount > this.limits.maxRecords)
        throw new LimitError("storage", `The simulated database holds at most ${this.limits.maxRecords} records.`);
    }
    rows[key] = record;
    this.current?.dbChanges.push({ table, id: key, before, after: record });
    return null;
  }

  private dbDelete(t: unknown, id: unknown) {
    const table = this.table(t);
    const key = this.id(id);
    this.ops().dbWrites++;
    this.fault("db.delete");
    const before = this.db[table]?.[key] ?? null;
    if (before !== null) {
      delete this.db[table][key];
      this.recordCount--;
      this.current?.dbChanges.push({ table, id: key, before, after: null });
    }
    return null;
  }

  private emit(kind: EffectKind, data: Record<string, unknown>, cap: Capability, result: () => unknown) {
    const rec = this.current;
    if (this.effects.length >= this.limits.maxEffects)
      throw new LimitError("output", `The run produced more than ${this.limits.maxEffects} external effects.`);
    const base = { seq: this.effects.length + 1, stepId: rec?.stepId ?? "", attempt: rec?.attempt ?? 1, kind, data };
    const key = typeof data.idempotencyKey === "string" && data.idempotencyKey ? data.idempotencyKey : null;
    try {
      this.fault(cap);
    } catch (e) {
      const err = e as ServiceError;
      const effect: Effect = { ...base, status: "failed", failure: { code: err.code, message: err.message } };
      this.effects.push(effect);
      rec?.effects.push(effect);
      throw e;
    }
    if (key && this.keys[kind].has(key)) {
      const effect: Effect = { ...base, status: "deduped" };
      this.effects.push(effect);
      rec?.effects.push(effect);
      return { ...(this.keys[kind].get(key) as object), deduped: true };
    }
    const value = result();
    if (key) this.keys[kind].set(key, value);
    const effect: Effect = { ...base, status: "delivered" };
    this.effects.push(effect);
    rec?.effects.push(effect);
    return value;
  }

  private email(msg: unknown) {
    if (!isPlainObject(msg)) bad("email.send expects an object like { to, template, reservationId }.");
    if (typeof msg.to !== "string" || !msg.to) bad("email.send requires a 'to' string.");
    if (typeof msg.template !== "string" || !msg.template) bad("email.send requires a 'template' string.");
    return this.emit("email", msg, "email.send", () => ({ messageId: `msg_${this.effects.length + 1}` }));
  }

  private ledger(entry: unknown) {
    if (!isPlainObject(entry)) bad("ledger.post expects an object like { kind, reservationId, amountCents }.");
    if (typeof entry.kind !== "string") bad("ledger.post requires a 'kind' string.");
    if (typeof entry.reservationId !== "string") bad("ledger.post requires a 'reservationId' string.");
    if (!Number.isInteger(entry.amountCents)) bad("ledger.post requires an integer 'amountCents'.");
    return this.emit("ledger", entry, "ledger.post", () => ({ entryId: `led_${this.effects.length + 1}` }));
  }

  private refund(req: unknown) {
    if (!isPlainObject(req)) bad("payments.refund expects an object like { reservationId, amountCents }.");
    if (typeof req.reservationId !== "string") bad("payments.refund requires a 'reservationId' string.");
    if (!Number.isInteger(req.amountCents) || (req.amountCents as number) <= 0)
      bad("payments.refund requires a positive integer 'amountCents'.");
    return this.emit("refund", req, "payments.refund", () => ({ refundId: `ref_${this.effects.length + 1}` }));
  }

  private cacheKey(k: unknown): string {
    if (typeof k !== "string" || !k || k.length > 200) bad("Cache keys must be non-empty strings.");
    return k;
  }

  private cacheGet(k: unknown) {
    const key = this.cacheKey(k);
    this.fault("cache.get");
    const entry = this.cache.get(key);
    const live = entry && (entry.expiresAt === null || this.clock < entry.expiresAt);
    if (entry && !live) this.cache.delete(key);
    if (live) this.ops().cacheHits++;
    else this.ops().cacheMisses++;
    this.current?.cacheOps.push({ op: "get", key, hit: !!live });
    return live ? entry.value : null;
  }

  private cacheSet(k: unknown, value: unknown, ttl: unknown) {
    const key = this.cacheKey(k);
    if (ttl !== null && ttl !== undefined && (typeof ttl !== "number" || !(ttl > 0)))
      bad("cache.set ttlMs must be a positive number of milliseconds, or omitted.");
    if (JSON.stringify(value ?? null).length > this.limits.maxRecordBytes) bad("Cached values are limited to 8 KB.");
    if (this.cache.size >= 500 && !this.cache.has(key)) throw new LimitError("storage", "The simulated cache holds at most 500 keys.");
    this.fault("cache.set");
    const ttlMs = typeof ttl === "number" ? ttl : null;
    this.cache.set(key, { value: value ?? null, expiresAt: ttlMs === null ? null : this.clock + ttlMs });
    this.current?.cacheOps.push({ op: "set", key, ttlMs });
    return null;
  }

  private cacheDelete(k: unknown) {
    const key = this.cacheKey(k);
    this.fault("cache.delete");
    this.cache.delete(key);
    this.current?.cacheOps.push({ op: "delete", key });
    return null;
  }

  log(level: "info" | "warn" | "error", text: string) {
    if (this.logLines >= this.limits.maxLogLines) {
      this.logsTruncated = true;
      return;
    }
    this.logLines++;
    const clipped = text.length > this.limits.maxLogChars ? `${text.slice(0, this.limits.maxLogChars)}…` : text;
    this.current?.logs.push({ level, text: clipped });
  }
}
