import type { ConceptId } from "@/engine/scenario";
import { CHAPTERS, chapterByNumber } from "./booking/chapters";
import { DRILLS, drillById } from "./booking/drills";
import type { Chapter, Drill, Mission } from "./types";

export type { Chapter, Drill, Mission };
export { CHAPTERS, DRILLS, chapterByNumber, drillById };

export const TRACK = {
  id: "booking",
  title: "The Booking Service That Keeps Growing",
  company: "Tidewater Tours",
  summary:
    "One small booking service, six production situations. Each chapter continues from the code you wrote in the last one.",
};

export const CONCEPTS: Record<ConceptId, { title: string; summary: string }> = {
  invariants: { title: "Invariants and validation", summary: "Rules the system keeps under every input." },
  "state-machines": { title: "State transitions", summary: "Which changes are legal from which state." },
  idempotency: { title: "Idempotency", summary: "Repeated requests and events take effect once." },
  ordering: { title: "Event ordering", summary: "Acting correctly when events arrive late or out of order." },
  reconciliation: { title: "Reconciliation and compensation", summary: "Repairing what cannot be undone." },
  "retry-safety": { title: "Retry safety", summary: "Recovering from partial failure without losing or repeating work." },
  "cache-consistency": { title: "Cache consistency", summary: "Bounding staleness while protecting the database." },
  compatibility: { title: "Backward compatibility", summary: "Changing formats without breaking existing clients." },
};

export const CONCEPT_IDS = Object.keys(CONCEPTS) as ConceptId[];

/** Mission ids: "ch3" for chapters, "drill:webhook-storm" for drills. */
export function missionById(id: string): Mission | undefined {
  if (id.startsWith("drill:")) return drillById(id.slice(6));
  const n = /^ch(\d)$/.exec(id);
  return n ? chapterByNumber(Number(n[1])) : undefined;
}

export const missionId = (m: Mission) => (m.kind === "chapter" ? m.id : `drill:${m.id}`);

export interface ApiDoc {
  signature: string;
  description: string;
}

/** The simulated capabilities available to project code. Nothing else is reachable. */
export const CTX_API: { group: string; items: ApiDoc[] }[] = [
  {
    group: "ctx.db — simulated document store",
    items: [
      { signature: "ctx.db.get(table, id)", description: "Returns a copy of the record, or null. Counts as one read." },
      { signature: "ctx.db.list(table, where?)", description: "Returns copies of records whose fields equal every value in where, sorted by id. Counts as one read." },
      { signature: "ctx.db.put(table, id, record)", description: "Stores a JSON copy of a plain object (max 8 KB). Mutating the object afterwards changes nothing stored." },
      { signature: "ctx.db.delete(table, id)", description: "Removes a record if present." },
      { signature: "ctx.db.transaction(fn)", description: "Runs fn synchronously; database writes inside it are rolled back if fn throws. External effects are never rolled back." },
    ],
  },
  {
    group: "External services — effects are recorded and never undone",
    items: [
      { signature: "ctx.email.send({ to, template, reservationId, idempotencyKey? })", description: "Sends an email. A repeated idempotencyKey returns the earlier result without sending again." },
      { signature: "ctx.ledger.post({ kind, reservationId, amountCents, idempotencyKey? })", description: "Posts a finance ledger entry. Same idempotencyKey behaviour." },
      { signature: "ctx.payments.refund({ reservationId, amountCents, idempotencyKey? })", description: "Refunds money through the payment provider. Same idempotencyKey behaviour." },
    ],
  },
  {
    group: "ctx.cache — simulated key-value cache",
    items: [
      { signature: "ctx.cache.get(key)", description: "Returns the value, or null if missing or expired. Does not count as a database read." },
      { signature: "ctx.cache.set(key, value, ttlMs?)", description: "Stores a JSON value. Without ttlMs it never expires." },
      { signature: "ctx.cache.delete(key)", description: "Removes a key." },
    ],
  },
  {
    group: "Time, ids and logs",
    items: [
      { signature: "ctx.clock.now()", description: "Simulated time in ms. Date.now() and new Date() use the same clock." },
      { signature: "ctx.ids.next(prefix)", description: "Deterministic ids such as ref_1, ref_2. Math.random() is seeded too." },
      { signature: "ctx.log(...values) / console.log", description: "Writes to the run log (300 lines, 500 characters each)." },
    ],
  },
];

export const RUNTIME_RULES = [
  "Your code runs in QuickJS inside a Web Worker: no DOM, no network, no browser storage, no npm packages.",
  "Import other project files with relative paths (import { x } from \"./helpers.js\"). TypeScript (.ts) files are compiled in the browser.",
  "Each handler must finish within 500 ms of real time; a whole run within 3 s and 32 MB of memory.",
  "Handlers may be async, but every ctx call is synchronous and returns immediately.",
  "Dependency failures throw an Error named SimulatedServiceError with a code such as UNAVAILABLE or TIMEOUT.",
];
