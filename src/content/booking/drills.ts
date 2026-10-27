// Daily drills: short, focused incidents in the Harbour Desk team's service.
// Each drill unlocks after the chapter that teaches its concept, and each seed
// produces a structurally different case (counts, order, faults), not just new names.
import type { ScenarioDef } from "@/engine/scenario";
import type { FaultRule } from "@/engine/types";
import type { Drill } from "../types";
import {
  allAcknowledged,
  availabilityProbes,
  commandsDoNotThrow,
  emailCount,
  expectResult,
  ledgerCount,
  listingBudget,
  listingFreshness,
  noOverbooking,
  refundCount,
  responseFields,
  statusProbes,
} from "./checks";
import { DRILL_STARTERS } from "./code";
import { CUSTOMERS, START_TIME, Steps, eventLabel, rng, slot, slotsState, v1Payment, v2Payment } from "./fixtures";

const LIMITS = [
  "Handlers run one at a time; interleavings are modelled as event order.",
  "Dependencies are in-memory simulations with documented behaviour.",
];

const plain = (seed: number) => ({ startTime: START_TIME, tickMs: 1000, faults: [] as FaultRule[], seed });

// ------------------------------------------------------------------ 1
const partyLimits: ScenarioDef = {
  id: "booking.drill.party-limits",
  version: 1,
  title: "The twelve-person walk-in",
  requiredHandlers: ["reserve", "getAvailability"],
  covers: ["Four invalid party sizes drawn from text, fractions, null and oversized groups", "The smallest and largest valid party"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const walk = slot("slot_walk", 30, 2900);
    const sneaky: unknown[] = [1.5, "4", 9, 12, "two"];
    const obvious: unknown[] = [0, -2, null];
    const chosenSneaky = r.shuffle(sneaky).slice(0, 2);
    const rest = r.shuffle([...obvious, ...sneaky.filter((x) => !chosenSneaky.includes(x))]).slice(0, 2);
    const invalid = r.shuffle([...chosenSneaky, ...rest]);
    const people = r.shuffle(CUSTOMERS);
    const cases = r.shuffle([...invalid.map((seats) => ({ seats, valid: false })), { seats: 1, valid: true }, { seats: 8, valid: true }]);
    const s = new Steps();
    cases.forEach((c, k) => s.reserve(`r${k + 1}`, people[k], walk, c.seats, `res_${k + 1}`));
    s.availability("p1", walk);
    return { ...plain(seed), seedState: slotsState(walk), steps: s.list };
  },
  checks: [],
};
partyLimits.checks = [
  {
    id: "party-limits.responses",
    title: "Only valid party sizes are accepted",
    rule: "seats must be an integer from 1 to 8; anything else returns INVALID_REQUEST.",
    concepts: ["invariants"],
    explanation: {
      why: "Comparisons such as seats < 1 are false for strings and NaN, so a check that looks complete can let text and fractions straight through.",
      investigate: ["List the accepted requests in the timeline and look at their seats values.", "Prefer an allow-list (Number.isInteger and a range) over a deny-list."],
    },
    evaluate(v) {
      const steps = v.built.steps.filter((st) => st.kind === "call" && st.handler === "reserve");
      const cases = steps.map((st) => {
        const seats = (st as { input: { seats: unknown } }).input.seats;
        const valid = Number.isInteger(seats) && (seats as number) >= 1 && (seats as number) <= 8;
        return { stepId: st.id, expect: valid ? ({ ok: true } as const) : { error: "INVALID_REQUEST" } };
      });
      return expectResult({ id: "", title: "", rule: "", concepts: [], explanation: { why: "", investigate: [] } }, cases).evaluate(v);
    },
  },
  availabilityProbes("party-limits.availability", ["p1"]),
  commandsDoNotThrow("party-limits.no-throw"),
];

// ------------------------------------------------------------------ 2
const doubleCancel: ScenarioDef = {
  id: "booking.drill.double-cancel",
  version: 1,
  title: "Cancelled twice, counted twice",
  requiredHandlers: ["reserve", "cancel", "getReservation", "getAvailability"],
  covers: ["A cancel request retried after a timeout", "Seats re-sold after the cancellation"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const cap = r.int(4, 6);
    const repeats = r.int(1, 2);
    const [a, b, c, d] = r.shuffle(CUSTOMERS);
    const sl = slot("slot_cycle", cap, 3100);
    const s = new Steps()
      .reserve("a1", a, sl, 2, "res_a")
      .reserve("b1", b, sl, cap - 2, "res_b")
      .cancel("a2", "res_a", `${a.name} cancels res_a`);
    for (let k = 0; k < repeats; k++) s.cancel(`a3_${k}`, "res_a", `${a.name}'s app retries the cancel after a timeout`);
    s.reserve("c1", c, sl, 2, "res_c")
      .reserve("d1", d, sl, 2, "res_d")
      .availability("p1", sl)
      .getReservation("q1", "res_a");
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list };
  },
  checks: [],
};
doubleCancel.checks = [
  noOverbooking("double-cancel.no-overbooking"),
  {
    ...expectResult(
      {
        id: "double-cancel.responses",
        title: "Repeated cancels are harmless",
        rule: "Cancelling an already cancelled reservation returns ok without releasing seats again; the slot then sells out correctly.",
        concepts: ["state-machines", "idempotency"],
        explanation: {
          why: "Clients retry cancellations when the network drops. A transition that runs twice must not have twice the effect.",
          investigate: ["Check the seat count after each cancel in the state inspector.", "Only the held → cancelled transition should release seats."],
        },
      },
      [],
    ),
    evaluate(v) {
      const repeats = v.built.steps.filter((st) => st.id.startsWith("a3_")).map((st) => ({ stepId: st.id, expect: { ok: true } as const }));
      return expectResult(
        { id: "", title: "", rule: "", concepts: [], explanation: { why: "", investigate: [] } },
        [...repeats, { stepId: "c1", expect: { ok: true } }, { stepId: "d1", expect: { error: "SOLD_OUT" } }],
      ).evaluate(v);
    },
  },
  availabilityProbes("double-cancel.availability", ["p1"]),
];

// ------------------------------------------------------------------ 3
const confirmedCancel: ScenarioDef = {
  id: "booking.drill.confirmed-cancel",
  version: 1,
  title: "Cancelling a paid booking",
  requiredHandlers: ["reserve", "cancel", "getReservation", "getAvailability", "handlePaymentEvent"],
  covers: ["A customer cancels after paying", "The freed-up-looking seats are requested by someone else"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const cap = r.int(3, 5);
    const party = r.int(1, cap - 1);
    const [a, b, c] = r.shuffle(CUSTOMERS);
    const sl = slot("slot_kayak", cap, 6500);
    const pay = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_a", party * 6500);
    const s = new Steps()
      .reserve("a1", a, sl, party, "res_a")
      .deliver("ea", pay, eventLabel(pay))
      .cancel("ax", "res_a", `${a.name} tries to cancel the paid booking in the app`)
      .reserve("b1", b, sl, cap - party, "res_b")
      .reserve("c1", c, sl, party, "res_c")
      .getReservation("qa", "res_a")
      .availability("p1", sl);
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list };
  },
  checks: [
    expectResult(
      {
        id: "confirmed-cancel.responses",
        title: "Paid bookings cannot be self-cancelled",
        rule: "cancel on a confirmed reservation returns ALREADY_CONFIRMED and changes nothing.",
        concepts: ["state-machines"],
        explanation: {
          why: "A paid booking cancelled without a refund is lost money for the customer; one cancelled with seats freed but no refund is an overbooking waiting to happen. This pilot sends those cases to support.",
          investigate: ["Write down which statuses may move to cancelled.", "Check the status before writing."],
        },
      },
      [
        { stepId: "ax", expect: { error: "ALREADY_CONFIRMED" } },
        { stepId: "b1", expect: { ok: true } },
        { stepId: "c1", expect: { error: "SOLD_OUT" } },
      ],
    ),
    statusProbes(
      {
        id: "confirmed-cancel.status",
        title: "The paid booking stays confirmed",
        rule: "res_a is still confirmed at the end.",
        concepts: ["state-machines"],
        explanation: { why: "The customer paid and was told they are booked.", investigate: ["Read back res_a."] },
      },
      [{ stepId: "qa", status: "confirmed" }],
    ),
    noOverbooking("confirmed-cancel.no-overbooking"),
  ],
};

// ------------------------------------------------------------------ 4
const webhookStorm: ScenarioDef = {
  id: "booking.drill.webhook-storm",
  version: 1,
  title: "Webhook storm",
  requiredHandlers: ["reserve", "getReservation", "handlePaymentEvent"],
  covers: ["Three payments, each delivered two to four times, in shuffled order"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const [a, b, c] = r.shuffle(CUSTOMERS);
    const sl = slot("slot_cruise", 12, 4800);
    const people = [a, b, c];
    const seats = people.map(() => r.int(1, 3));
    const events = people.map((_, k) => v1Payment(`evt_${r.hex()}`, "payment.succeeded", `res_${k + 1}`, seats[k] * 4800));
    const s = new Steps();
    people.forEach((p, k) => s.reserve(`r${k + 1}`, p, sl, seats[k], `res_${k + 1}`));
    const deliveries = r.shuffle(events.flatMap((e) => Array.from({ length: r.int(2, 4) }, () => e)));
    const seen = new Set<string>();
    deliveries.forEach((e, k) => {
      const first = !seen.has(e.id);
      seen.add(e.id);
      s.deliver(`d${k + 1}`, e, eventLabel(e, first ? "Provider delivers" : "Provider redelivers"));
    });
    people.forEach((_, k) => s.getReservation(`q${k + 1}`, `res_${k + 1}`));
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list };
  },
  checks: [],
};
const stormItems = (n = 3) => Array.from({ length: n }, (_, k) => ({ reservationId: `res_${k + 1}`, who: `res_${k + 1}`, expected: 1 }));
webhookStorm.checks = [
  emailCount(
    {
      id: "webhook-storm.email",
      title: "One confirmation per booking",
      rule: "Each paid reservation receives exactly one booking-confirmed email.",
      concepts: ["idempotency"],
      explanation: { why: "Every redelivery is another email unless the handler recognises it.", investigate: ["Deduplicate on the event id."] },
    },
    "booking-confirmed",
    stormItems(),
  ),
  ledgerCount(
    {
      id: "webhook-storm.ledger",
      title: "One ledger entry per payment",
      rule: "Each payment is posted exactly once.",
      concepts: ["idempotency"],
      explanation: { why: "Duplicated revenue has to be found and reversed by hand.", investigate: ["Count ledger effects per reservation."] },
    },
    stormItems(),
  ),
  statusProbes(
    {
      id: "webhook-storm.status",
      title: "All bookings are confirmed",
      rule: "Each reservation ends confirmed.",
      concepts: ["state-machines"],
      explanation: { why: "Deduplication must still let the first delivery through.", investigate: ["Check the first delivery of each event."] },
    },
    [1, 2, 3].map((k) => ({ stepId: `q${k}`, status: "confirmed" })),
  ),
  allAcknowledged("webhook-storm.acked", ["idempotency"]),
];

// ------------------------------------------------------------------ 5
const reserveRetry: ScenarioDef = {
  id: "booking.drill.reserve-retry",
  version: 1,
  title: "The mobile retry",
  requiredHandlers: ["reserve", "getReservation", "getAvailability", "handlePaymentEvent"],
  covers: ["Identical reserve retries after the booking was paid", "Reuse of a reservation id with a different party size"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const cap = r.int(4, 6);
    const retries = r.int(1, 2);
    const [a, b, c] = r.shuffle(CUSTOMERS);
    const sl = slot("slot_lighthouse", cap, 1500);
    const pay = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_a", 2 * 1500);
    const s = new Steps().reserve("a1", a, sl, 2, "res_a").deliver("ea", pay, eventLabel(pay));
    for (let k = 0; k < retries; k++) s.reserve(`a2_${k}`, a, sl, 2, "res_a", "Mobile app retry after a timeout");
    s.reserve("b1", b, sl, cap - 2, "res_b")
      .reserve("a3", a, sl, 3, "res_a", "Buggy client reuses the id")
      .reserve("c1", c, sl, 1, "res_c")
      .getReservation("qa", "res_a")
      .availability("p1", sl);
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list };
  },
  checks: [],
};
reserveRetry.checks = [
  {
    id: "reserve-retry.responses",
    title: "Retries get the original answer",
    rule: "An identical retry of reserve returns ok with the existing reservation; reusing the id with different details returns DUPLICATE_RESERVATION.",
    concepts: ["idempotency"],
    explanation: {
      why: "The client cannot tell a lost response from a failed request, so it retries. The retry must not create, overwrite or downgrade anything.",
      investigate: ["Look up the reservation id before writing.", "Compare the retry's details with what is stored."],
    },
    evaluate(v) {
      const retries = v.built.steps.filter((st) => st.id.startsWith("a2_")).map((st) => ({ stepId: st.id, expect: { ok: true } as const }));
      return expectResult({ id: "", title: "", rule: "", concepts: [], explanation: { why: "", investigate: [] } }, [
        ...retries,
        { stepId: "b1", expect: { ok: true } },
        { stepId: "a3", expect: { error: "DUPLICATE_RESERVATION" } },
        { stepId: "c1", expect: { error: "SOLD_OUT" } },
      ]).evaluate(v);
    },
  },
  statusProbes(
    {
      id: "reserve-retry.status",
      title: "The paid booking stays confirmed",
      rule: "A retry never moves a confirmed reservation back to held.",
      concepts: ["idempotency", "state-machines"],
      explanation: { why: "Overwriting on retry silently undoes the payment confirmation.", investigate: ["Read back res_a after the retries."] },
    },
    [{ stepId: "qa", status: "confirmed" }],
  ),
  availabilityProbes("reserve-retry.availability", ["p1"]),
];

// ------------------------------------------------------------------ 6
const doubleCharge: ScenarioDef = {
  id: "booking.drill.double-charge",
  version: 1,
  title: "Charged twice",
  requiredHandlers: ["reserve", "getReservation", "handlePaymentEvent"],
  covers: ["Two distinct successful payments for one booking", "A redelivery of the second payment", "An unaffected booking alongside"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const [a, b] = r.shuffle(CUSTOMERS);
    const sl = slot("slot_food", 10, 3900);
    const seats = r.int(1, 3);
    const p1 = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_a", seats * 3900, 1);
    const p2 = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_a", seats * 3900, 2);
    const pb = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_b", 3900, 1);
    const s = new Steps()
      .reserve("a1", a, sl, seats, "res_a")
      .reserve("b1", b, sl, 1, "res_b")
      .deliver("e1", p1, eventLabel(p1))
      .deliver("eb", pb, eventLabel(pb))
      .deliver("e2", p2, `${eventLabel(p2)}: ${a.name} double-clicked Pay`);
    if (r.next() < 0.6) s.deliver("e2b", p2, eventLabel(p2, "Provider redelivers"));
    s.getReservation("qa", "res_a").getReservation("qb", "res_b");
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list };
  },
  checks: [],
};
doubleCharge.checks = [
  {
    ...refundCount(
      {
        id: "double-charge.refund",
        title: "The second charge is refunded once",
        rule: "A second, different successful payment for an already paid reservation is refunded exactly once. Other bookings get no refund.",
        concepts: ["reconciliation"],
        explanation: {
          why: "Event-id deduplication is not enough here: these are two genuine payments. Keeping both is overcharging.",
          investigate: ["Compare the two event ids for res_a.", "Record which payment confirmed the booking; anything else is surplus."],
        },
      },
      [],
    ),
    evaluate(v) {
      const seats = (v.step("a1") as { input: { seats: number } }).input.seats;
      return refundCount(
        { id: "", title: "", rule: "", concepts: [], explanation: { why: "", investigate: [] } },
        [
          { reservationId: "res_a", who: "res_a", expected: 1, amountCents: seats * 3900 },
          { reservationId: "res_b", who: "res_b", expected: 0 },
        ],
      ).evaluate(v);
    },
  },
  emailCount(
    {
      id: "double-charge.email",
      title: "One confirmation, not two",
      rule: "res_a receives exactly one booking-confirmed email.",
      concepts: ["idempotency"],
      explanation: { why: "The second payment does not make it a second booking.", investigate: ["Check what the second payment triggers."] },
    },
    "booking-confirmed",
    [
      { reservationId: "res_a", who: "res_a", expected: 1 },
      { reservationId: "res_b", who: "res_b", expected: 1 },
    ],
  ),
  statusProbes(
    {
      id: "double-charge.status",
      title: "Both bookings are confirmed",
      rule: "res_a and res_b end confirmed.",
      concepts: ["state-machines"],
      explanation: { why: "Refunding the surplus must not cancel the booking.", investigate: ["Read back both reservations."] },
    },
    [
      { stepId: "qa", status: "confirmed" },
      { stepId: "qb", status: "confirmed" },
    ],
  ),
];

// ------------------------------------------------------------------ 7
const staleFailure: ScenarioDef = {
  id: "booking.drill.stale-failure",
  version: 1,
  title: "Old news",
  requiredHandlers: ["reserve", "getReservation", "handlePaymentEvent"],
  covers: ["Failures delivered after the success they preceded", "Failures delivered in order", "A booking that only ever failed"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const people = r.shuffle(CUSTOMERS).slice(0, 4);
    const sl = slot("slot_sky", 12, 3500);
    // Roles: 0 and 1 have a stale failure (success first); 2 fails then succeeds in order; 3 only fails.
    const roles = r.shuffle([0, 1, 2, 3]);
    const s = new Steps();
    people.forEach((p, k) => s.reserve(`r${k + 1}`, p, sl, 1, `res_${k + 1}`));
    const deliveries: { id: string; e: Record<string, unknown>; label: string }[] = [];
    roles.forEach((role, k) => {
      const res = `res_${k + 1}`;
      const fail = v1Payment(`evt_${r.hex()}`, "payment.failed", res, 3500, 1);
      const ok = v1Payment(`evt_${r.hex()}`, "payment.succeeded", res, 3500, 2);
      if (role <= 1) deliveries.push({ id: `ok${k + 1}`, e: ok, label: eventLabel(ok) }, { id: `f${k + 1}`, e: fail, label: `${eventLabel(fail)}, delayed` });
      else if (role === 2) deliveries.push({ id: `f${k + 1}`, e: fail, label: eventLabel(fail) }, { id: `ok${k + 1}`, e: ok, label: eventLabel(ok) });
      else deliveries.push({ id: `f${k + 1}`, e: fail, label: eventLabel(fail) });
    });
    deliveries.forEach((d) => s.deliver(d.id, d.e, d.label));
    people.forEach((_, k) => s.getReservation(`q${k + 1}`, `res_${k + 1}`));
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list };
  },
  checks: [],
};
const staleRoles = (v: { built: { steps: { id: string }[] } }) => {
  const ids = v.built.steps.map((s) => s.id);
  return [1, 2, 3, 4].map((k) => {
    const ok = ids.indexOf(`ok${k}`);
    const f = ids.indexOf(`f${k}`);
    return { k, stale: ok >= 0 && ok < f, inOrder: ok > f, onlyFail: ok < 0 };
  });
};
staleFailure.checks = [
  {
    id: "stale-failure.emails",
    title: "Failure emails only while payment is pending",
    rule: "A held reservation gets one payment-failed email per failed attempt; a stale failure after a success sends nothing.",
    concepts: ["ordering"],
    explanation: {
      why: "The newest fact wins. A failure that arrives after the success it preceded is old news, and acting on it tells a paying customer they failed.",
      investigate: ["For each reservation, list its events in delivery order and in attempt order.", "Check the status and attempt number before acting."],
    },
    evaluate(v) {
      const items = staleRoles(v).map((x) => ({ reservationId: `res_${x.k}`, who: `res_${x.k}${x.stale ? " (stale failure)" : ""}`, expected: x.stale ? 0 : 1 }));
      return emailCount({ id: "", title: "", rule: "", concepts: [], explanation: { why: "", investigate: [] } }, "payment-failed", items).evaluate(v);
    },
  },
  {
    id: "stale-failure.status",
    title: "Paid bookings stay confirmed",
    rule: "Reservations with a successful payment end confirmed; the one that only failed stays held.",
    concepts: ["ordering", "state-machines"],
    explanation: { why: "A stale event must never move a reservation backwards.", investigate: ["Read back each reservation."] },
    evaluate(v) {
      const cases = staleRoles(v).map((x) => ({ stepId: `q${x.k}`, status: x.onlyFail ? "held" : "confirmed" }));
      return statusProbes({ id: "", title: "", rule: "", concepts: [], explanation: { why: "", investigate: [] } }, cases).evaluate(v);
    },
  },
  allAcknowledged("stale-failure.acked", ["ordering"]),
];

// ------------------------------------------------------------------ 8
const latePayment: ScenarioDef = {
  id: "booking.drill.late-payment",
  version: 1,
  title: "Payment after cancellation",
  requiredHandlers: ["reserve", "cancel", "getReservation", "getAvailability", "handlePaymentEvent"],
  covers: ["Two cancellations overtaken by their payments", "Redelivery of a late payment", "A normal paid booking"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const [a, b, c] = r.shuffle(CUSTOMERS);
    const sl = slot("slot_walk", 8, 2900);
    const pa = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_a", 2 * 2900);
    const pb = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_b", 2900);
    const pc = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_c", 3 * 2900);
    const s = new Steps()
      .reserve("a1", a, sl, 2, "res_a")
      .reserve("b1", b, sl, 1, "res_b")
      .reserve("c1", c, sl, 3, "res_c")
      .cancel("ax", "res_a", `${a.name} cancels res_a`)
      .deliver("eb", pb, eventLabel(pb))
      .deliver("ea", pa, `${eventLabel(pa)}, after the cancellation`);
    const dupA = r.int(0, 2);
    for (let k = 0; k < dupA; k++) s.deliver(`ea${k}`, pa, eventLabel(pa, "Provider redelivers"));
    s.cancel("cx", "res_c", `${c.name} cancels res_c`)
      .deliver("ec", pc, `${eventLabel(pc)}, after the cancellation`)
      .getReservation("qa", "res_a")
      .getReservation("qb", "res_b")
      .getReservation("qc", "res_c")
      .availability("p1", sl);
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list };
  },
  checks: [
    refundCount(
      {
        id: "late-payment.refunds",
        title: "Late payments are refunded once",
        rule: "Each payment for a cancelled reservation is refunded exactly once, for the amount paid. Paid bookings are not refunded.",
        concepts: ["reconciliation"],
        explanation: {
          why: "The customer cancelled before the money arrived. Keeping it is wrong; confirming it overrides their decision.",
          investigate: ["Check the reservation status when the payment arrives.", "Make the refund safe to repeat."],
        },
      },
      [
        { reservationId: "res_a", who: "res_a", expected: 1, amountCents: 5800 },
        { reservationId: "res_b", who: "res_b", expected: 0 },
        { reservationId: "res_c", who: "res_c", expected: 1, amountCents: 8700 },
      ],
    ),
    statusProbes(
      {
        id: "late-payment.status",
        title: "Cancellations stand",
        rule: "res_a and res_c stay cancelled; res_b is confirmed.",
        concepts: ["ordering", "state-machines"],
        explanation: { why: "A late event must not undo a later decision.", investigate: ["Read back each reservation."] },
      },
      [
        { stepId: "qa", status: "cancelled" },
        { stepId: "qb", status: "confirmed" },
        { stepId: "qc", status: "cancelled" },
      ],
    ),
    availabilityProbes("late-payment.availability", ["p1"]),
  ],
};

// ------------------------------------------------------------------ 9
const earlyWebhook: ScenarioDef = {
  id: "booking.drill.early-webhook",
  version: 1,
  title: "The early webhook",
  requiredHandlers: ["reserve", "getReservation", "handlePaymentEvent"],
  covers: ["A payment event that arrives before the reservation it pays for"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const [a, b, c] = r.shuffle(CUSTOMERS);
    const sl = slot("slot_cruise", 10, 4800);
    const pay = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_a", 2 * 4800);
    const s = new Steps()
      .deliver("ea", pay, `${eventLabel(pay)} before the booking request reached us`, { retryAfter: 2, maxAttempts: 5 })
      .reserve("a1", a, sl, 2, "res_a", "Slow mobile connection")
      .reserve("b1", b, sl, 1, "res_b");
    if (r.next() < 0.5) s.reserve("c1", c, sl, 1, "res_c");
    s.getReservation("qb", "res_b").getReservation("qa", "res_a");
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list };
  },
  checks: [
    statusProbes(
      {
        id: "early-webhook.status",
        title: "The early payment still confirms the booking",
        rule: "Once the reservation exists, the payment that arrived first confirms it.",
        concepts: ["ordering"],
        explanation: {
          why: "Acknowledging and dropping an event you cannot apply yet loses a payment. Either ask for redelivery or remember it until you can apply it.",
          investigate: ["Find what your handler returned for the first delivery.", "Returning { ack: false } asks the provider to try again later."],
        },
      },
      [{ stepId: "qa", status: "confirmed" }],
    ),
    emailCount(
      {
        id: "early-webhook.email",
        title: "One confirmation is sent",
        rule: "res_a receives exactly one booking-confirmed email.",
        concepts: ["ordering", "idempotency"],
        explanation: { why: "The customer paid; they should hear about it once.", investigate: ["Check every attempt of the delivery."] },
      },
      "booking-confirmed",
      [{ reservationId: "res_a", who: "res_a", expected: 1 }],
    ),
    ledgerCount(
      {
        id: "early-webhook.ledger",
        title: "The payment is posted once",
        rule: "res_a has exactly one payment ledger entry.",
        concepts: ["ordering"],
        explanation: { why: "Finance needs the payment recorded even when it arrives early.", investigate: ["Check the ledger effects."] },
      },
      [{ reservationId: "res_a", who: "res_a", expected: 1, amountCents: 9600 }],
    ),
    allAcknowledged("early-webhook.acked", ["ordering"]),
  ],
};

// ------------------------------------------------------------------ 10
const emailOutage: ScenarioDef = {
  id: "booking.drill.email-outage",
  version: 1,
  title: "Email provider outage",
  requiredHandlers: ["reserve", "getReservation", "handlePaymentEvent"],
  covers: ["An outage lasting one to three deliveries", "A duplicate delivery for an unaffected booking"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const [a, b] = r.shuffle(CUSTOMERS);
    const sl = slot("slot_kayak", 10, 6500);
    const pa = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_a", 6500);
    const pb = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_b", 2 * 6500);
    const outage = r.int(1, 3);
    const s = new Steps()
      .reserve("a1", a, sl, 1, "res_a")
      .reserve("b1", b, sl, 2, "res_b")
      .deliver("ea", pa, eventLabel(pa))
      .deliver("eb", pb, eventLabel(pb))
      .deliver("eb2", pb, eventLabel(pb, "Provider redelivers"))
      .advance("t1", 20_000)
      .getReservation("qb", "res_b")
      .getReservation("qb2", "res_b")
      .getReservation("qa", "res_a");
    const faults: FaultRule[] = Array.from({ length: outage }, (_, k) => ({
      capability: "email.send",
      stepId: "ea",
      attempt: k + 1,
      code: "UNAVAILABLE",
      message: "Email provider returned 503 Service Unavailable",
    }));
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list, faults };
  },
  checks: [
    emailCount(
      {
        id: "email-outage.email",
        title: "Confirmations survive the outage",
        rule: "Each paid reservation ends with exactly one booking-confirmed email.",
        concepts: ["retry-safety"],
        explanation: {
          why: "If the event is marked handled before the email goes out, the retry is skipped and the email never happens.",
          investigate: ["Open the failed attempt and look at what was written before the failure."],
        },
      },
      "booking-confirmed",
      [
        { reservationId: "res_a", who: "res_a", expected: 1 },
        { reservationId: "res_b", who: "res_b", expected: 1 },
      ],
    ),
    ledgerCount(
      {
        id: "email-outage.ledger",
        title: "Payments are posted once",
        rule: "Each payment has exactly one ledger entry.",
        concepts: ["retry-safety"],
        explanation: { why: "Retries repeat everything that already worked.", investigate: ["Compare ledger effects across attempts."] },
      },
      [
        { reservationId: "res_a", who: "res_a", expected: 1 },
        { reservationId: "res_b", who: "res_b", expected: 1 },
      ],
    ),
    allAcknowledged("email-outage.acked", ["retry-safety"]),
  ],
};

// ------------------------------------------------------------------ 11
const ledgerTimeout: ScenarioDef = {
  id: "booking.drill.ledger-timeout",
  version: 1,
  title: "The ledger timeout",
  requiredHandlers: ["reserve", "getReservation", "handlePaymentEvent"],
  covers: ["A ledger timeout after other effects already happened", "A second booking processed normally"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const [a, b] = r.shuffle(CUSTOMERS);
    const sl = slot("slot_cycle", 10, 3100);
    const pa = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_a", 2 * 3100);
    const pb = v1Payment(`evt_${r.hex()}`, "payment.succeeded", "res_b", 3100);
    const first = r.next() < 0.5;
    const s = new Steps().reserve("a1", a, sl, 2, "res_a").reserve("b1", b, sl, 1, "res_b");
    if (first) s.deliver("ea", pa, eventLabel(pa)).deliver("eb", pb, eventLabel(pb));
    else s.deliver("eb", pb, eventLabel(pb)).deliver("ea", pa, eventLabel(pa));
    s.getReservation("qb", "res_b").getReservation("qa", "res_a").getReservation("qa2", "res_a");
    const faults: FaultRule[] = [{ capability: "ledger.post", stepId: "ea", attempt: 1, code: "TIMEOUT", message: "Ledger write timed out after 2 s" }];
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list, faults };
  },
  checks: [
    emailCount(
      {
        id: "ledger-timeout.email",
        title: "No duplicate confirmation after the retry",
        rule: "Each reservation receives exactly one booking-confirmed email.",
        concepts: ["retry-safety"],
        explanation: {
          why: "Whatever ran before the timeout runs again on the retry. An email without an idempotency key, or without a record that it was sent, goes out twice.",
          investigate: ["List the effects of the first attempt for res_a.", "Make each one safe to repeat, or record it once it succeeded."],
        },
      },
      "booking-confirmed",
      [
        { reservationId: "res_a", who: "res_a", expected: 1 },
        { reservationId: "res_b", who: "res_b", expected: 1 },
      ],
    ),
    ledgerCount(
      {
        id: "ledger-timeout.ledger",
        title: "The payment is eventually posted once",
        rule: "Each payment has exactly one ledger entry.",
        concepts: ["retry-safety"],
        explanation: { why: "The timeout delays the entry; it must not lose it.", investigate: ["Check the retry's ledger effect."] },
      },
      [
        { reservationId: "res_a", who: "res_a", expected: 1, amountCents: 6200 },
        { reservationId: "res_b", who: "res_b", expected: 1, amountCents: 3100 },
      ],
    ),
    allAcknowledged("ledger-timeout.acked", ["retry-safety"]),
  ],
};

// ------------------------------------------------------------------ 12
const cancelFreshness: ScenarioDef = {
  id: "booking.drill.cancel-freshness",
  version: 1,
  title: "Seats that never come back",
  requiredHandlers: ["reserve", "cancel", "getAvailability", "getSlotSummary"],
  covers: ["A slot that sells out, then frees up after a cancellation", "Listing views spaced five simulated seconds apart"],
  limitations: [...LIMITS, "Steps are 5 simulated seconds apart."],
  build(seed) {
    const r = rng(seed);
    const cap = r.int(4, 6);
    const [a, b, c] = r.shuffle(CUSTOMERS);
    const sl = slot("slot_sky", cap, 3500);
    const s = new Steps();
    let n = 0;
    const views = (k: number) => {
      for (let i = 0; i < k; i++) s.summary(`v${++n}`, sl);
    };
    views(2);
    s.reserve("ra", a, sl, 2, "res_a");
    views(2);
    s.reserve("rb", b, sl, cap - 2, "res_b");
    views(r.int(2, 4));
    s.cancel("xa", "res_a", `${a.name} cancels res_a`);
    views(r.int(6, 8));
    s.reserve("rc", c, sl, 1, "res_c");
    views(2);
    s.advance("t1", 60_000);
    views(2);
    return { startTime: START_TIME, tickMs: 5000, faults: [], seedState: slotsState(sl), steps: s.list };
  },
  checks: [listingFreshness("cancel-freshness.fresh", 30_000), listingBudget("cancel-freshness.budget", 9), noOverbooking("cancel-freshness.no-overbooking")],
};

// ------------------------------------------------------------------ 13
const readBudget: ScenarioDef = {
  id: "booking.drill.read-budget",
  version: 1,
  title: "Launch-day traffic",
  requiredHandlers: ["reserve", "cancel", "getAvailability", "getSlotSummary"],
  covers: ["Thirty-plus listing views two simulated seconds apart", "Three writes during the burst"],
  limitations: [...LIMITS, "Steps are 2 simulated seconds apart."],
  build(seed) {
    const r = rng(seed);
    const [a, b] = r.shuffle(CUSTOMERS);
    const sl = slot("slot_cruise", 12, 4800);
    const s = new Steps();
    let n = 0;
    const views = (k: number) => {
      for (let i = 0; i < k; i++) s.summary(`v${++n}`, sl);
    };
    views(r.int(8, 10));
    s.reserve("ra", a, sl, r.int(1, 4), "res_a");
    views(r.int(8, 10));
    s.reserve("rb", b, sl, r.int(1, 4), "res_b");
    views(r.int(8, 10));
    s.cancel("xa", "res_a", `${a.name} cancels res_a`);
    views(r.int(6, 8));
    return { startTime: START_TIME, tickMs: 2000, faults: [], seedState: slotsState(sl), steps: s.list };
  },
  checks: [listingBudget("read-budget.budget", 8), listingFreshness("read-budget.fresh", 30_000)],
};

// ------------------------------------------------------------------ 14
const mixedClients: ScenarioDef = {
  id: "booking.drill.mixed-clients",
  version: 1,
  title: "Two app versions",
  requiredHandlers: ["reserve", "getReservation", "getAvailability"],
  covers: ["A random mix of v1 and v2 booking requests", "One contradictory request", "Read-backs by old clients"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const people = r.shuffle(CUSTOMERS).slice(0, 6);
    const sl = slot("slot_walk", 30, 2900);
    const s = new Steps();
    people.slice(0, 5).forEach((p, k) => {
      const v1 = k === 0 || (k !== 1 && r.next() < 0.5);
      const adults = r.int(1, 3);
      const children = r.int(0, 2);
      const body = v1
        ? { reservationId: `res_${k + 1}`, slotId: sl.id, customerId: p.id, seats: adults }
        : { reservationId: `res_${k + 1}`, slotId: sl.id, customerId: p.id, party: children ? { adults, children } : { adults } };
      s.reserveBody(`r${k + 1}`, body, v1 ? `${p.name} books ${adults} from the mobile app` : `${p.name} books ${adults} adult(s)${children ? ` + ${children} child(ren)` : ""} on the web`, v1 ? "Mobile app 4.2 (v1)" : "Web checkout (v2)");
    });
    const x = people[5];
    s.reserveBody("rx", { reservationId: "res_x", slotId: sl.id, customerId: x.id, seats: 4, party: { adults: 2, children: 1 } }, `${x.name}'s request says seats: 4 but the party adds up to 3`, "Partner API");
    [1, 2, 3, 4, 5].forEach((k) => s.getReservation(`q${k}`, `res_${k}`, `Mobile app reads res_${k}`));
    s.availability("p1", sl);
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list };
  },
  checks: [],
};
mixedClients.checks = [
  expectResult(
    {
      id: "mixed-clients.responses",
      title: "Both client versions can book",
      rule: "v1 { seats } and v2 { party } requests are accepted; contradictory ones return INVALID_REQUEST.",
      concepts: ["compatibility"],
      explanation: {
        why: "The mobile app updates slowly. Requiring the new shape turns a web release into an outage for mobile users.",
        investigate: ["Normalise both shapes into one internal party before validating."],
      },
    },
    [
      ...[1, 2, 3, 4, 5].map((k) => ({ stepId: `r${k}`, expect: { ok: true } as const })),
      { stepId: "rx", expect: { error: "INVALID_REQUEST" } },
    ],
  ),
  {
    id: "mixed-clients.fields",
    title: "Read-backs keep seats and add party",
    rule: "getReservation returns seats (total) and party { adults, children } for every booking.",
    concepts: ["compatibility"],
    explanation: { why: "Old clients read seats. Removing it breaks them even if booking works.", investigate: ["Compare the read-back with what a v1 client expects."] },
    evaluate(v) {
      const expect: Record<string, Record<string, unknown>> = {};
      for (let k = 1; k <= 5; k++) {
        const input = (v.step(`r${k}`) as { input: { seats?: number; party?: { adults: number; children?: number } } }).input;
        const party = input.party ? { adults: input.party.adults, children: input.party.children ?? 0 } : { adults: input.seats!, children: 0 };
        expect[`q${k}`] = { seats: party.adults + party.children, party };
      }
      return responseFields(
        { id: "", title: "", rule: "", concepts: [], explanation: { why: "", investigate: [] } },
        [1, 2, 3, 4, 5].map((k) => `q${k}`),
        ["reservationId", "seats", "status", "party"],
        expect,
      ).evaluate(v);
    },
  },
  availabilityProbes("mixed-clients.availability", ["p1"]),
];

// ------------------------------------------------------------------ 15
const envelopeMigration: ScenarioDef = {
  id: "booking.drill.envelope-migration",
  version: 1,
  title: "Envelope migration",
  requiredHandlers: ["reserve", "getReservation", "handlePaymentEvent"],
  covers: ["Three payments in v1, v2 or both formats", "Duplicates within and across formats"],
  limitations: LIMITS,
  build(seed) {
    const r = rng(seed);
    const people = r.shuffle(CUSTOMERS).slice(0, 3);
    const sl = slot("slot_lighthouse", 20, 1500);
    const s = new Steps();
    const seats = people.map(() => r.int(1, 4));
    people.forEach((p, k) => s.reserve(`r${k + 1}`, p, sl, seats[k], `res_${k + 1}`));
    const deliveries: { e: Record<string, unknown>; label: string }[] = [];
    people.forEach((_, k) => {
      const id = `evt_${r.hex()}`;
      const amount = seats[k] * 1500;
      const v1 = v1Payment(id, "payment.succeeded", `res_${k + 1}`, amount);
      const v2 = v2Payment(id, "payment.succeeded", `res_${k + 1}`, amount);
      const mode = k === 0 ? "both" : r.pick(["v1", "v2", "both"] as const);
      if (mode !== "v2") deliveries.push({ e: v1, label: `Provider delivers ${id} (v1 format)` });
      if (mode !== "v1") deliveries.push({ e: v2, label: `Provider delivers ${id} (v2 envelope)` });
      if (r.next() < 0.4) deliveries.push({ e: r.next() < 0.5 ? v1 : v2, label: `Provider redelivers ${id}` });
    });
    r.shuffle(deliveries).forEach((d, k) => s.deliver(`d${k + 1}`, d.e, d.label));
    people.forEach((_, k) => s.getReservation(`q${k + 1}`, `res_${k + 1}`));
    return { ...plain(seed), seedState: slotsState(sl), steps: s.list };
  },
  checks: [],
};
envelopeMigration.checks = [
  emailCount(
    {
      id: "envelope-migration.email",
      title: "One confirmation per payment, whatever the format",
      rule: "Each reservation receives exactly one booking-confirmed email across v1 and v2 deliveries.",
      concepts: ["idempotency", "compatibility"],
      explanation: {
        why: "A processed-events key that includes the format treats one event as two.",
        investigate: ["Check the key you deduplicate on.", "Normalise first, then deduplicate on the provider's event id."],
      },
    },
    "booking-confirmed",
    stormItems(),
  ),
  {
    id: "envelope-migration.ledger",
    title: "Each payment is posted once with the right amount",
    rule: "v1 amountCents and v2 data.amount.cents produce one ledger entry with the same amount.",
    concepts: ["compatibility"],
    explanation: { why: "Finance reconciles against the provider. Amounts must match whichever format delivered them.", investigate: ["Check how you read the amount from each format."] },
    evaluate(v) {
      const items = [1, 2, 3].map((k) => ({
        reservationId: `res_${k}`,
        who: `res_${k}`,
        expected: 1,
        amountCents: (v.step(`r${k}`) as { input: { seats: number } }).input.seats * 1500,
      }));
      return ledgerCount({ id: "", title: "", rule: "", concepts: [], explanation: { why: "", investigate: [] } }, items).evaluate(v);
    },
  },
  allAcknowledged("envelope-migration.acked", ["compatibility"]),
];

// ------------------------------------------------------------------ Catalogue

export const DRILLS: Drill[] = [
  {
    kind: "drill", id: "party-limits", title: "The twelve-person walk-in", concepts: ["invariants"], difficulty: 1, minutes: 10, prerequisite: 1,
    incident: "A school group tried to book twelve seats on the food walk and got in. So did someone whose app sent the party size as the word \"two\".",
    requirements: ["seats must be an integer from 1 to 8.", "Invalid requests return INVALID_REQUEST and store nothing.", "No command may throw for bad input."],
    starter: DRILL_STARTERS["party-limits"], scenario: partyLimits,
    hints: [
      { title: "Where to look", body: "Find which accepted requests had unusual seats values. What does \"two\" < 1 evaluate to?" },
      { title: "An approach", body: "Replace the deny-list with an allow-list: Number.isInteger(seats) && seats >= 1 && seats <= 8." },
    ],
    takeaways: ["Comparisons with non-numbers are false, not errors.", "Allow-list valid input."],
    variation: "Which invalid party sizes appear, and in which order.",
  },
  {
    kind: "drill", id: "double-cancel", title: "Cancelled twice, counted twice", concepts: ["state-machines", "idempotency"], difficulty: 1, minutes: 10, prerequisite: 1,
    incident: "Harbour Desk tracks seats with a counter so availability is one read. After a flaky-network afternoon, the cycling loop is booked beyond capacity.",
    requirements: ["Cancelling an already cancelled reservation returns ok and changes nothing.", "Seats are released only on the held → cancelled transition.", "No slot is overbooked."],
    starter: DRILL_STARTERS["double-cancel"], scenario: doubleCancel,
    hints: [
      { title: "Where to look", body: "Watch the seatCounters table in the state inspector across the repeated cancels." },
      { title: "An approach", body: "Check the current status before changing the counter; return early if it is already cancelled." },
    ],
    takeaways: ["Counters make every repeated transition visible.", "Guard transitions on the current state."],
    variation: "Slot capacity and how many times the cancel is retried.",
  },
  {
    kind: "drill", id: "confirmed-cancel", title: "Cancelling a paid booking", concepts: ["state-machines"], difficulty: 2, minutes: 10, prerequisite: 2,
    incident: "Support asked for a simple cancel button. A customer who had already paid pressed it, their seats were resold, and nobody refunded them.",
    requirements: ["Only held reservations can be cancelled by customers.", "cancel on a confirmed reservation returns ALREADY_CONFIRMED and changes nothing; support handles those refunds.", "No slot is overbooked."],
    starter: DRILL_STARTERS["confirmed-cancel"], scenario: confirmedCancel,
    hints: [
      { title: "Where to look", body: "What status does res_a have when the cancel arrives?" },
      { title: "An approach", body: "List the allowed transitions and reject the cancel unless the reservation is held (or already cancelled)." },
    ],
    takeaways: ["A transition table is a product decision written down.", "Some transitions belong to people, not endpoints."],
    variation: "Capacity and party size.",
  },
  {
    kind: "drill", id: "webhook-storm", title: "Webhook storm", concepts: ["idempotency"], difficulty: 1, minutes: 10, prerequisite: 2,
    incident: "The payment provider had a bad hour and replayed its queue. Every customer from that hour got several confirmations.",
    requirements: ["Each payment event takes effect once, however often it is delivered.", "Every delivery is acknowledged."],
    starter: DRILL_STARTERS["webhook-storm"], scenario: webhookStorm,
    hints: [
      { title: "Where to look", body: "Group the deliveries in the timeline by event id." },
      { title: "An approach", body: "Record processed event ids, or pass idempotency keys to the ledger and email services, and skip work you have already done." },
    ],
    takeaways: ["Deduplicate on the sender's identity.", "Duplicates are acknowledged, not rejected."],
    variation: "How many times each event is delivered and the delivery order.",
  },
  {
    kind: "drill", id: "reserve-retry", title: "The mobile retry", concepts: ["idempotency", "state-machines"], difficulty: 2, minutes: 15, prerequisite: 2,
    incident: "The mobile app retries a booking request when the response is slow. A customer paid, the app retried, and their booking went back to unpaid.",
    requirements: ["An identical reserve retry returns ok with the existing reservation and changes nothing.", "Reusing a reservation id with different details returns DUPLICATE_RESERVATION.", "Retries never hold extra seats."],
    starter: DRILL_STARTERS["reserve-retry"], scenario: reserveRetry,
    hints: [
      { title: "Where to look", body: "Compare res_a's stored record before and after the retry." },
      { title: "An approach", body: "Look up the reservation id first; if it exists, compare details and return the stored result instead of writing." },
    ],
    takeaways: ["Client-generated ids make commands retryable.", "An upsert is not an idempotent command."],
    variation: "Capacity and number of retries.",
  },
  {
    kind: "drill", id: "double-charge", title: "Charged twice", concepts: ["reconciliation"], difficulty: 2, minutes: 15, prerequisite: 3,
    incident: "A customer double-clicked Pay. The provider took two payments with two different event ids. The service confirmed once and kept both.",
    requirements: ["The first successful payment confirms the booking.", "Any further distinct successful payment for the same reservation is refunded exactly once.", "Only one confirmation email is sent."],
    starter: DRILL_STARTERS["double-charge"], scenario: doubleCharge,
    hints: [
      { title: "Where to look", body: "What does the handler do with payment.succeeded for a reservation that is already confirmed?" },
      { title: "An approach", body: "Store which event paid for the reservation. A different paying event is surplus: refund it with a key derived from its event id." },
    ],
    takeaways: ["Duplicates by id and duplicates by intent are different problems.", "Reconciliation compares what happened with what should have."],
    variation: "Party size and whether the second payment is redelivered.",
  },
  {
    kind: "drill", id: "stale-failure", title: "Old news", concepts: ["ordering"], difficulty: 2, minutes: 15, prerequisite: 3,
    incident: "Four customers, four payment histories, delivered in whatever order the provider's queue produced. Two of them were told their payment failed after it succeeded.",
    requirements: ["A held reservation gets a payment-failed email for each failed attempt.", "A failure older than a success changes nothing.", "Paid bookings stay confirmed."],
    starter: DRILL_STARTERS["stale-failure"], scenario: staleFailure,
    hints: [
      { title: "Where to look", body: "Sort each reservation's events by attempt number and compare with the delivery order." },
      { title: "An approach", body: "Ignore payment.failed unless the reservation is still held." },
    ],
    takeaways: ["The current state is the cheapest ordering guard.", "Keep a positive control so 'ignore everything' fails."],
    variation: "Which customers get stale failures, in-order failures, or only failures.",
  },
  {
    kind: "drill", id: "late-payment", title: "Payment after cancellation", concepts: ["reconciliation", "ordering"], difficulty: 2, minutes: 15, prerequisite: 3,
    incident: "Two customers cancelled while their banks were slow. Both payments arrived later. One of them arrived twice.",
    requirements: ["A payment for a cancelled reservation is refunded exactly once.", "The reservation stays cancelled; no confirmation is sent.", "Normal payments are unaffected."],
    starter: DRILL_STARTERS["late-payment"], scenario: latePayment,
    hints: [
      { title: "Where to look", body: "What status does res_a have when its payment arrives?" },
      { title: "An approach", body: "Branch on status: held confirms, cancelled refunds (with an idempotency key), confirmed does nothing new." },
    ],
    takeaways: ["Compensate when you cannot undo.", "Compensation must be idempotent too."],
    variation: "How many times the late payment is redelivered.",
  },
  {
    kind: "drill", id: "early-webhook", title: "The early webhook", concepts: ["ordering"], difficulty: 3, minutes: 15, prerequisite: 3,
    incident: "On a slow mobile connection, the payment provider told us about a payment before the booking request reached us. The service shrugged and dropped it.",
    requirements: ["A payment for a reservation that does not exist yet must not be lost.", "Once the reservation exists, the payment confirms it once.", "Every delivery is eventually acknowledged."],
    starter: DRILL_STARTERS["early-webhook"], scenario: earlyWebhook,
    hints: [
      { title: "Where to look", body: "Read the handler's response to the first delivery. What does the provider do with { ack: true }?" },
      { title: "Two families of answers", body: "Ask for redelivery with { ack: false } until the reservation exists, or store the payment and apply it when reserve runs." },
    ],
    takeaways: ["Acknowledging means 'I took responsibility'.", "Redelivery is a free retry queue; use it deliberately."],
    variation: "Customers and how many other requests arrive in between.",
  },
  {
    kind: "drill", id: "email-outage", title: "Email provider outage", concepts: ["retry-safety"], difficulty: 2, minutes: 15, prerequisite: 4,
    incident: "Harbour Desk 'claims' each event before processing so two deliveries can never both run it. Then the email provider went down for a few minutes.",
    requirements: ["Each paid reservation ends with exactly one confirmation email and one ledger entry.", "Every delivery is eventually acknowledged."],
    starter: DRILL_STARTERS["email-outage"], scenario: emailOutage,
    hints: [
      { title: "Where to look", body: "On the retry, what does the handler find in processedEvents?" },
      { title: "An approach", body: "Mark the event processed only after its effects succeed, and make the effects safe to repeat." },
    ],
    takeaways: ["Claim-first trades duplicates for losses.", "Record completion, not intent."],
    variation: "How many deliveries the outage lasts.",
  },
  {
    kind: "drill", id: "ledger-timeout", title: "The ledger timeout", concepts: ["retry-safety"], difficulty: 2, minutes: 15, prerequisite: 4,
    incident: "The ledger timed out once. The retry worked, and the customer got two confirmation emails.",
    requirements: ["Each reservation receives exactly one confirmation email and one ledger entry, despite the timeout."],
    starter: DRILL_STARTERS["ledger-timeout"], scenario: ledgerTimeout,
    hints: [
      { title: "Where to look", body: "List the effects of the first attempt for res_a, in order." },
      { title: "An approach", body: "Give the email an idempotencyKey derived from the reservation, or record that it was sent before moving on." },
    ],
    takeaways: ["Order of effects decides which ones repeat.", "Every effect before a possible failure needs a retry story."],
    variation: "Which booking's event arrives first.",
  },
  {
    kind: "drill", id: "cancel-freshness", title: "Seats that never come back", concepts: ["cache-consistency"], difficulty: 2, minutes: 15, prerequisite: 5,
    incident: "Harbour Desk clears the listing cache when someone books. A tour sold out, someone cancelled, and the listing kept saying 'sold out' for an hour.",
    requirements: ["Listings may lag reality by at most 30 seconds.", "At most 9 listing views may read the database.", "No overbooking."],
    starter: DRILL_STARTERS["cancel-freshness"], scenario: cancelFreshness,
    hints: [
      { title: "Where to look", body: "Which writes change availability, and which of them touch the cache?" },
      { title: "An approach", body: "Every write that changes availability must invalidate (or update) the listing key, or the TTL must stay inside the freshness promise." },
    ],
    takeaways: ["Invalidation must cover every writer, not the common one.", "Cancellations are writes too."],
    variation: "Capacity and how many views happen after the cancellation.",
  },
  {
    kind: "drill", id: "read-budget", title: "Launch-day traffic", concepts: ["cache-consistency"], difficulty: 2, minutes: 15, prerequisite: 5,
    incident: "Harbour Desk's listing endpoint always asks the database. It is always right, and on launch day the database fell over.",
    requirements: ["At most 8 listing views may read the database.", "Listings may lag reality by at most 30 seconds."],
    starter: DRILL_STARTERS["read-budget"], scenario: readBudget,
    hints: [
      { title: "Where to look", body: "Count the listing views that performed database reads." },
      { title: "An approach", body: "Cache summaries in ctx.cache, then decide how they stay inside the 30-second promise: invalidation on writes, or a TTL." },
    ],
    takeaways: ["Freshness and load are one trade-off with two dials.", "Write the budget down; then you can test it."],
    variation: "Party sizes and how many views fall between writes.",
  },
  {
    kind: "drill", id: "mixed-clients", title: "Two app versions", concepts: ["compatibility"], difficulty: 2, minutes: 15, prerequisite: 6,
    incident: "Harbour Desk rewrote booking for the new web checkout. The old mobile app started failing every booking the same afternoon.",
    requirements: ["Accept v1 { seats } and v2 { party } requests; reject contradictory ones.", "getReservation keeps seats and includes party for every booking."],
    starter: DRILL_STARTERS["mixed-clients"], scenario: mixedClients,
    hints: [
      { title: "Where to look", body: "Compare a v1 request and its response with a v2 one." },
      { title: "An approach", body: "Normalise both request shapes into one party; store seats and party; return both." },
    ],
    takeaways: ["Expand first; contract only when old clients are gone.", "Normalise at the edge."],
    variation: "The mix of v1 and v2 requests and party sizes.",
  },
  {
    kind: "drill", id: "envelope-migration", title: "Envelope migration", concepts: ["compatibility", "idempotency"], difficulty: 3, minutes: 15, prerequisite: 6,
    incident: "Harbour Desk added v2 envelope support. During the provider's migration, the same events arrived in both formats, and every one of them was processed twice.",
    requirements: ["v1 and v2 deliveries of the same event id take effect once.", "Amounts are read correctly from both formats.", "Every delivery is acknowledged."],
    starter: DRILL_STARTERS["envelope-migration"], scenario: envelopeMigration,
    hints: [
      { title: "Where to look", body: "Look at the processedEvents keys in the state inspector." },
      { title: "An approach", body: "Normalise the event, then deduplicate on the provider's id alone." },
    ],
    takeaways: ["Identity outlives format.", "Deduplication keys are part of your contract with the sender."],
    variation: "Which payments arrive in v1, v2 or both formats, and which are redelivered.",
  },
];

export const drillById = (id: string) => DRILLS.find((d) => d.id === id);
