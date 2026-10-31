// Exercises are content, served by the registry (see registry.ts). This module keeps what is
// part of the app itself: the simulated API learners program against and the runtime rules.
import type { Catalog, CatalogEntry, Mission } from "./types";

export type { Catalog, CatalogEntry, Chapter, ConceptInfo, Drill, Kata, Lab, LabLevel, Mission, TrackInfo } from "./types";
export { TRACK } from "./catalog";

/** Mission ids: "ch3" for chapters, "drill:webhook-storm" for drills. */
export const missionId = (m: Mission) => (m.kind === "chapter" ? m.id : `drill:${m.id}`);

export const chaptersOf = (c: Catalog): CatalogEntry[] =>
  c.exercises.filter((e) => e.kind === "chapter").sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
export const drillsOf = (c: Catalog): CatalogEntry[] => c.exercises.filter((e) => e.kind === "drill").sort((a, b) => a.position - b.position);
export const labsOf = (c: Catalog): CatalogEntry[] => c.exercises.filter((e) => e.kind === "lab").sort((a, b) => a.position - b.position);
export const katasOf = (c: Catalog): CatalogEntry[] => c.exercises.filter((e) => e.kind === "kata").sort((a, b) => a.position - b.position);
export const LEVEL_LABEL = { sde1: "SDE 1", sde2: "SDE 2" } as const;
export const conceptTitle = (c: Catalog | null | undefined, id: string) => c?.concepts.find((x) => x.id === id)?.title ?? id;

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
