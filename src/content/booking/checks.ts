// Reusable checks for the booking track. Every check reads only observable behaviour:
// handler responses, external effects recorded by the simulator, and timing.
// None of them depend on how a learner stores data internally.
import { compact, type CheckDef, type CheckEval, type CheckEvidence, type ConceptId, type TraceView } from "@/engine/scenario";
import type { Effect, StepRecord } from "@/engine/types";

type Explain = CheckDef["explanation"];

interface Base {
  id: string;
  title: string;
  rule: string;
  concepts: ConceptId[];
  explanation: Explain;
}

const make = (b: Base, evaluate: (v: TraceView) => CheckEval): CheckDef => ({ ...b, evaluate });

const ev = (seqs: number[], detail: string): CheckEvidence => ({ seqs, detail });

export const seatsOf = (input: unknown): number => {
  const i = (input ?? {}) as { seats?: unknown; party?: { adults?: unknown; children?: unknown } };
  if (Number.isInteger(i.seats)) return i.seats as number;
  if (i.party && Number.isInteger(i.party.adults)) {
    return (i.party.adults as number) + (Number.isInteger(i.party.children) ? (i.party.children as number) : 0);
  }
  return 0;
};

const capacityOf = (v: TraceView, slotId: string): number =>
  Number(((v.built.seedState.slots ?? {})[slotId] as { capacity?: number } | undefined)?.capacity ?? 0);

interface HoldPoint {
  rec: StepRecord;
  slotId: string;
  total: number;
}

/** Seats held per slot over time, derived only from the service's own successful responses. */
export function holdTimeline(v: TraceView): HoldPoint[] {
  const holds = new Map<string, { slotId: string; seats: number; released: boolean }>();
  const totals = new Map<string, number>();
  const points: HoldPoint[] = [];
  for (const r of v.records()) {
    if (r.status !== "ok") continue;
    const value = r.value as { ok?: unknown } | null;
    if (!value || value.ok !== true) continue;
    const input = (r.input ?? {}) as { reservationId?: string; slotId?: string };
    if (r.handler === "reserve" && input.reservationId && input.slotId && !holds.has(input.reservationId)) {
      const seats = seatsOf(input);
      holds.set(input.reservationId, { slotId: input.slotId, seats, released: false });
      const total = (totals.get(input.slotId) ?? 0) + seats;
      totals.set(input.slotId, total);
      points.push({ rec: r, slotId: input.slotId, total });
    } else if (r.handler === "cancel" && input.reservationId) {
      const h = holds.get(input.reservationId);
      if (h && !h.released) {
        h.released = true;
        const total = (totals.get(h.slotId) ?? 0) - h.seats;
        totals.set(h.slotId, total);
        points.push({ rec: r, slotId: h.slotId, total });
      }
    }
  }
  return points;
}

function totalAt(points: HoldPoint[], slotId: string, seq: number): number {
  let total = 0;
  for (const p of points) if (p.slotId === slotId && p.rec.seq < seq) total = p.total;
  return total;
}

export function noOverbooking(id: string, explanation?: Partial<Explain>): CheckDef {
  return make(
    {
      id,
      title: "No slot is overbooked",
      rule: "Seats on accepted, uncancelled reservations never exceed a slot's capacity.",
      concepts: ["invariants"],
      explanation: {
        why: "An overbooked tour means people turn up with a confirmation and no seat. It is the one promise this service exists to keep.",
        investigate: [
          "Find the first reservation in the timeline that pushed the total past capacity.",
          "Check where reserve decides whether seats are available, and what it counts.",
        ],
        ...explanation,
      },
    },
    (v) => {
      const over = holdTimeline(v).filter((p) => p.total > capacityOf(v, p.slotId));
      if (!over.length) return { passed: true, summary: "Accepted seats stayed within capacity on every slot." };
      const first = over[0];
      return {
        passed: false,
        summary: `${first.slotId} reached ${first.total} accepted seats with capacity ${capacityOf(v, first.slotId)}.`,
        evidence: over.slice(0, 4).map((p) => ev([p.rec.seq], `After "${p.rec.label}", ${p.total} seats were accepted on a ${capacityOf(v, p.slotId)}-seat slot.`)),
      };
    },
  );
}

export function expectResult(
  b: Base,
  cases: { stepId: string; expect: { ok: true } | { error: string } }[],
): CheckDef {
  return make(b, (v) => {
    const bad: CheckEvidence[] = [];
    for (const c of cases) {
      const rec = v.final(c.stepId);
      const step = v.step(c.stepId);
      const label = step?.label ?? c.stepId;
      if (!rec) {
        bad.push(ev([], `"${label}" did not run.`));
        continue;
      }
      if ("ok" in c.expect) {
        if (!v.ok(c.stepId)) bad.push(ev([rec.seq], `"${label}" should succeed, but ${v.describe(c.stepId)}.`));
      } else if (v.errorCode(c.stepId) !== c.expect.error) {
        bad.push(ev([rec.seq], `"${label}" should return error ${c.expect.error}, but ${v.describe(c.stepId)}.`));
      }
    }
    return bad.length
      ? { passed: false, summary: `${bad.length} of ${cases.length} responses did not match the contract.`, evidence: bad }
      : { passed: true, summary: `All ${cases.length} responses matched the contract.` };
  });
}

export function availabilityProbes(id: string, probeIds: string[], explanation?: Partial<Explain>): CheckDef {
  return make(
    {
      id,
      title: "Availability matches accepted reservations",
      rule: "getAvailability reports capacity minus seats on accepted, uncancelled reservations, and never a negative number.",
      concepts: ["invariants"],
      explanation: {
        why: "Availability is what customers and support see. If it disagrees with the bookings you accepted, someone acts on a number that is not true.",
        investigate: ["Compare the probe's answer with the reservations accepted before it in the timeline.", "Check which statuses your count includes."],
        ...explanation,
      },
    },
    (v) => {
      const points = holdTimeline(v);
      const bad: CheckEvidence[] = [];
      for (const pid of probeIds) {
        const rec = v.final(pid);
        const input = (v.step(pid) as { input?: { slotId?: string } } | undefined)?.input;
        if (!rec || !input?.slotId) continue;
        const expected = Math.max(0, capacityOf(v, input.slotId) - totalAt(points, input.slotId, rec.seq));
        const got = (rec.value as { available?: unknown } | null)?.available;
        if (rec.status !== "ok" || got !== expected) {
          bad.push(ev([rec.seq], `"${rec.label}" ${v.describe(pid)}; expected available: ${expected}.`));
        }
      }
      return bad.length
        ? { passed: false, summary: `${bad.length} availability answer${bad.length > 1 ? "s were" : " was"} wrong.`, evidence: bad }
        : { passed: true, summary: "Every availability answer matched the accepted reservations." };
    },
  );
}

export function statusProbes(b: Base, cases: { stepId: string; status: string }[]): CheckDef {
  return make(b, (v) => {
    const bad: CheckEvidence[] = [];
    for (const c of cases) {
      const rec = v.final(c.stepId);
      const got = (rec?.value as { status?: unknown } | null | undefined)?.status;
      if (!rec || rec.status !== "ok" || got !== c.status) {
        bad.push(ev(rec ? [rec.seq] : [], `"${rec?.label ?? c.stepId}" ${v.describe(c.stepId)}; expected status "${c.status}".`));
      }
    }
    return bad.length
      ? { passed: false, summary: `${bad.length} reservation${bad.length > 1 ? "s ended" : " ended"} in the wrong state.`, evidence: bad }
      : { passed: true, summary: `All ${cases.length} reservations ended in the expected state.` };
  });
}

const forRes = (id: string) => (e: Effect) => e.data.reservationId === id;

function countCheck(
  b: Base,
  items: { reservationId: string; who: string; expected: number }[],
  select: (v: TraceView, reservationId: string) => Effect[],
  noun: (n: number) => string,
  extra?: (v: TraceView, reservationId: string, found: Effect[]) => string | undefined,
): CheckDef {
  return make(b, (v) => {
    const bad: CheckEvidence[] = [];
    for (const it of items) {
      const found = select(v, it.reservationId);
      const problem = extra?.(v, it.reservationId, found);
      if (found.length !== it.expected || problem) {
        const seqs = [
          ...new Set(found.map((e) => v.trace.steps.find((r) => r.stepId === e.stepId && r.attempt === e.attempt)?.seq ?? 0).filter(Boolean)),
        ];
        bad.push(
          ev(
            seqs,
            problem ??
              `${it.who}: ${found.length} ${noun(found.length)} delivered, expected ${it.expected}.${seqs.length > 1 ? ` They came from ${seqs.length} separate handler runs.` : ""}`,
          ),
        );
      }
    }
    return bad.length
      ? { passed: false, summary: `${bad.length} of ${items.length} reservations had the wrong number of effects.`, evidence: bad }
      : { passed: true, summary: `Each reservation produced exactly the expected effects.` };
  });
}

export function emailCount(b: Base, template: string, items: { reservationId: string; who: string; expected: number }[]): CheckDef {
  return countCheck(
    b,
    items,
    (v, id) => v.delivered("email", (e) => forRes(id)(e) && e.data.template === template),
    (n) => `"${template}" email${n === 1 ? "" : "s"}`,
  );
}

export function ledgerCount(b: Base, items: { reservationId: string; who: string; expected: number; amountCents?: number }[]): CheckDef {
  return countCheck(
    b,
    items,
    (v, id) => v.delivered("ledger", (e) => forRes(id)(e) && e.data.kind === "payment"),
    (n) => `payment ledger entr${n === 1 ? "y" : "ies"}`,
    (_v, id, found) => {
      const it = items.find((i) => i.reservationId === id);
      if (it?.amountCents === undefined || found.length !== it.expected) return undefined;
      const wrong = found.find((e) => e.data.amountCents !== it.amountCents);
      return wrong ? `${it.who}: ledger amount was ${compact(wrong.data.amountCents)}, expected ${it.amountCents}.` : undefined;
    },
  );
}

export function refundCount(b: Base, items: { reservationId: string; who: string; expected: number; amountCents?: number }[]): CheckDef {
  return countCheck(
    b,
    items,
    (v, id) => v.delivered("refund", forRes(id)),
    (n) => `refund${n === 1 ? "" : "s"}`,
    (_v, id, found) => {
      const it = items.find((i) => i.reservationId === id);
      if (it?.amountCents === undefined || found.length !== it.expected) return undefined;
      const wrong = found.find((e) => e.data.amountCents !== it.amountCents);
      return wrong ? `${it.who}: refunded ${compact(wrong.data.amountCents)}, expected ${it.amountCents}.` : undefined;
    },
  );
}

export function allAcknowledged(id: string, concepts: ConceptId[], explanation?: Partial<Explain>): CheckDef {
  return make(
    {
      id,
      title: "Every delivery is eventually acknowledged",
      rule: "Each webhook delivery ends with { ack: true }, possibly after retries. None is retried until the provider gives up.",
      concepts,
      explanation: {
        why: "A delivery that is never acknowledged is retried until the provider gives up and drops it, often with an alert to finance. Duplicates and stale events should be acknowledged and ignored.",
        investigate: ["Look for deliveries marked 'retries exhausted' in the timeline.", "Check which branch returns { ack: false } or throws for that event."],
        ...explanation,
      },
    },
    (v) => {
      const deliverIds = [...new Set(v.trace.steps.filter((r) => r.kind === "deliver").map((r) => r.stepId))];
      const bad: CheckEvidence[] = [];
      for (const sid of deliverIds) {
        const last = v.final(sid)!;
        const acked = last.status === "ok" && (last.value as { ack?: unknown }).ack === true;
        if (!acked) bad.push(ev(v.seqsOf(sid), `"${last.label}" was never acknowledged after ${last.attempt} attempt${last.attempt > 1 ? "s" : ""} (last: ${v.describe(sid)}).`));
      }
      return bad.length
        ? { passed: false, summary: `${bad.length} deliver${bad.length > 1 ? "ies were" : "y was"} never acknowledged.`, evidence: bad }
        : { passed: true, summary: `All ${deliverIds.length} deliveries were acknowledged.` };
    },
  );
}

export function commandsDoNotThrow(id: string): CheckDef {
  return make(
    {
      id,
      title: "Commands answer instead of crashing",
      rule: "reserve, cancel and the read handlers return a documented response for bad input instead of throwing.",
      concepts: ["invariants"],
      explanation: {
        why: "An exception becomes a 500 for the customer and an alert for whoever is on call. Expected bad input deserves an expected answer.",
        investigate: ["Open the step marked 'threw' and read the stack trace.", "Validate input before using it to read the database."],
      },
    },
    (v) => {
      const bad = v.records().filter((r) => r.kind === "call" && (r.status === "threw" || r.status === "invalid"));
      return bad.length
        ? {
            passed: false,
            summary: `${bad.length} command${bad.length > 1 ? "s" : ""} threw or broke the response contract.`,
            evidence: bad.slice(0, 5).map((r) => ev([r.seq], `"${r.label}": ${r.status === "threw" ? `threw ${r.error?.name}: ${r.error?.message}` : r.contractNote}`)),
          }
        : { passed: true, summary: "Every command returned a documented response." };
    },
  );
}

/** Truth for one slot over time: available seats as implied by accepted reservations. */
function availabilitySegments(v: TraceView, slotId: string) {
  const cap = capacityOf(v, slotId);
  const segs = [{ from: Number.NEGATIVE_INFINITY, value: cap }];
  for (const p of holdTimeline(v)) if (p.slotId === slotId) segs.push({ from: p.rec.at, value: Math.max(0, cap - p.total) });
  return segs;
}

export function listingFreshness(id: string, windowMs: number): CheckDef {
  return make(
    {
      id,
      title: `Listings are at most ${windowMs / 1000} s out of date`,
      rule: `Every getSlotSummary answer equals the slot's real availability at some moment in the previous ${windowMs / 1000} seconds.`,
      concepts: ["cache-consistency"],
      explanation: {
        why: "Product agreed listings may lag a little. Beyond that, customers pick tours that are full or skip tours that have just freed up, and support pays for it.",
        investigate: [
          "Find the first stale listing and the write just before it that changed availability.",
          "Decide how that write should reach the cache: invalidate the key, update it, or bound its lifetime.",
        ],
      },
    },
    (v) => {
      const bad: CheckEvidence[] = [];
      let checked = 0;
      for (const r of v.records("getSlotSummary")) {
        const slotId = (r.input as { slotId?: string })?.slotId;
        if (!slotId || r.status !== "ok" || r.value === null) continue;
        checked++;
        const shown = (r.value as { available?: unknown }).available;
        const segs = availabilitySegments(v, slotId);
        const windowStart = r.at - windowMs;
        const fresh = segs.some((s, i) => {
          const end = i + 1 < segs.length ? segs[i + 1].from : Number.POSITIVE_INFINITY;
          return s.value === shown && s.from <= r.at && end > windowStart;
        });
        if (!fresh) {
          const current = [...segs].reverse().find((s) => s.from <= r.at)!;
          const since = Number.isFinite(current.from) ? `${Math.round((r.at - current.from) / 1000)} s` : "the start";
          bad.push(ev([r.seq], `"${r.label}" showed ${compact(shown)} seats; actual has been ${current.value} for ${since}.`));
        }
      }
      return bad.length
        ? { passed: false, summary: `${bad.length} of ${checked} listing views were staler than ${windowMs / 1000} s.`, evidence: bad.slice(0, 6) }
        : { passed: true, summary: `All ${checked} listing views were within the freshness bound.` };
    },
  );
}

export function listingBudget(id: string, maxUncached: number): CheckDef {
  return make(
    {
      id,
      title: `At most ${maxUncached} listing views reach the database`,
      rule: `Across the scenario, no more than ${maxUncached} getSlotSummary calls perform a database read. Each db.get or db.list counts.`,
      concepts: ["cache-consistency"],
      explanation: {
        why: "The listing page is the busiest endpoint. The database team set this budget after the last launch-day incident; meeting it is part of the requirement, not an optimisation.",
        investigate: ["Count the listing views marked with database reads in the timeline.", "Serve repeated views from ctx.cache, and decide how entries stay fresh."],
      },
    },
    (v) => {
      const calls = v.records("getSlotSummary");
      const touching = calls.filter((r) => r.ops.dbReads > 0);
      return touching.length <= maxUncached
        ? { passed: true, summary: `${touching.length} of ${calls.length} listing views read the database (budget ${maxUncached}).` }
        : {
            passed: false,
            summary: `${touching.length} of ${calls.length} listing views read the database; the budget is ${maxUncached}.`,
            evidence: [ev(touching.slice(0, 8).map((r) => r.seq), `${touching.length} views performed ${touching.reduce((n, r) => n + r.ops.dbReads, 0)} database reads in total.`)],
          };
    },
  );
}

export function responseFields(b: Base, probeIds: string[], required: string[], expect?: Record<string, Record<string, unknown>>): CheckDef {
  return make(b, (v) => {
    const bad: CheckEvidence[] = [];
    for (const pid of probeIds) {
      const rec = v.final(pid);
      const value = rec?.value as Record<string, unknown> | null | undefined;
      if (!rec || rec.status !== "ok" || !value) {
        bad.push(ev(rec ? [rec.seq] : [], `"${rec?.label ?? pid}" ${v.describe(pid)}.`));
        continue;
      }
      const missing = required.filter((f) => !(f in value) || value[f] === undefined);
      if (missing.length) bad.push(ev([rec.seq], `"${rec.label}" is missing ${missing.map((m) => `"${m}"`).join(", ")}: ${compact(value)}`));
      for (const [field, want] of Object.entries(expect?.[pid] ?? {})) {
        if (JSON.stringify(value[field]) !== JSON.stringify(want)) {
          bad.push(ev([rec.seq], `"${rec.label}": ${field} was ${compact(value[field])}, expected ${compact(want)}.`));
        }
      }
    }
    return bad.length
      ? { passed: false, summary: `${bad.length} response problem${bad.length > 1 ? "s" : ""} found.`, evidence: bad }
      : { passed: true, summary: "Every response kept the fields existing clients depend on." };
  });
}
