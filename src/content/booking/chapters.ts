// "The Booking Service That Keeps Growing": six connected chapters.
// Tidewater Tours and everyone in it are fictional.
import type { ScenarioDef } from "@/engine/scenario";
import type { Chapter } from "../types";
import {
  allAcknowledged,
  availabilityProbes,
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
import { CHAPTER_NEW_FILES } from "./code";
import { CUSTOMERS, START_TIME, Steps, eventLabel, rng, slot, slotsState, v1Payment, v2Payment } from "./fixtures";

const SIM_LIMITS = [
  "Handlers run one at a time to completion. Interleavings are modelled as event order, not as concurrent threads or real database transactions.",
  "The database, cache, email, ledger and payment provider are in-memory simulations with documented behaviour, not real services.",
  "Simulated time advances one second per step unless a step says otherwise. Wall-clock timings are not measured or graded.",
];

// ---------------------------------------------------------------- Chapter 1

const ch1Scenario: ScenarioDef = {
  id: "booking.ch1",
  version: 1,
  title: "First launch",
  requiredHandlers: ["reserve", "cancel", "getReservation", "getAvailability"],
  covers: [
    "Filling a slot to capacity and rejecting the next requests",
    "Cancelling and re-using freed seats",
    "Party sizes of 0, negative, fractional, text and above the limit",
    "Unknown slots and unknown reservations",
  ],
  limitations: SIM_LIMITS,
  build(seed) {
    const r = rng(seed);
    const cap = seed === 1 ? 4 : r.int(3, 6);
    const [a, b, c, d, e, f, g, h, i, j] = seed === 1 ? CUSTOMERS : r.shuffle(CUSTOMERS);
    const cruise = slot("slot_cruise", cap, 4800);
    const walk = slot("slot_walk", 20, 2900);
    const s = new Steps()
      .reserve("a1", a, cruise, 2, "res_a")
      .reserve("b1", b, cruise, cap - 2, "res_b")
      .reserve("c1", c, cruise, 1, "res_c")
      .reserve("d1", d, cruise, 2, "res_d")
      .availability("p1", cruise)
      .cancel("a2", "res_a", `${a.name} cancels res_a`)
      .reserve("d2", d, cruise, 2, "res_d2")
      .reserve("e1", e, walk, 0, "res_e")
      .reserve("f1", f, walk, -1, "res_f")
      .reserve("g1", g, walk, 2.5, "res_g")
      .reserve("h1", h, walk, "2", "res_h")
      .reserve("i1", i, walk, 9, "res_i")
      .reserve("j1", j, walk, 8, "res_j")
      .reserve("x1", a, slot("slot_ferry", 0, 0), 1, "res_x")
      .cancel("x2", "res_missing", "Support cancels a reservation id that does not exist")
      .getReservation("q1", "res_a")
      .getReservation("q2", "res_b")
      .availability("p2", cruise, `Check seats left on ${cruise.title} after the cancellation`);
    return { startTime: START_TIME, tickMs: 1000, seedState: slotsState(cruise, walk), steps: s.list, faults: [] };
  },
  checks: [
    noOverbooking("ch1.no-overbooking"),
    expectResult(
      {
        id: "ch1.sold-out",
        title: "Full slots reject new requests",
        rule: "When the requested seats exceed what is left, reserve returns { ok: false, error: \"SOLD_OUT\" }.",
        concepts: ["invariants"],
        explanation: {
          why: "Rejecting clearly is what lets the website offer another date. Accepting and apologising later costs refunds and trust.",
          investigate: ["Compare the seats requested with the seats still available at that moment.", "Make the capacity decision before writing anything."],
        },
      },
      [
        { stepId: "c1", expect: { error: "SOLD_OUT" } },
        { stepId: "d1", expect: { error: "SOLD_OUT" } },
        { stepId: "d2", expect: { ok: true } },
      ],
    ),
    expectResult(
      {
        id: "ch1.party-size",
        title: "Party sizes are validated",
        rule: "seats must be a whole number from 1 to the slot's maxPartySize (8). Anything else returns INVALID_REQUEST.",
        concepts: ["invariants"],
        explanation: {
          why: "Bad input that gets stored becomes bad data everywhere else: availability, invoices, guide manifests. A string \"2\" added to a number does not stay a number for long.",
          investigate: ["Look at the stored reservations in the state inspector after the invalid requests.", "Validate type, range and integer-ness before checking capacity."],
        },
      },
      [
        { stepId: "e1", expect: { error: "INVALID_REQUEST" } },
        { stepId: "f1", expect: { error: "INVALID_REQUEST" } },
        { stepId: "g1", expect: { error: "INVALID_REQUEST" } },
        { stepId: "h1", expect: { error: "INVALID_REQUEST" } },
        { stepId: "i1", expect: { error: "INVALID_REQUEST" } },
        { stepId: "j1", expect: { ok: true } },
      ],
    ),
    statusProbes(
      {
        id: "ch1.cancel",
        title: "Cancelling frees the booking",
        rule: "cancel moves a held reservation to \"cancelled\"; its seats become available again.",
        concepts: ["state-machines"],
        explanation: {
          why: "Cancellation is a state transition, not a deletion. Other parts of the system still need to know the booking existed.",
          investigate: ["Read back the cancelled reservation.", "Check that your availability count ignores cancelled reservations."],
        },
      },
      [
        { stepId: "q1", status: "cancelled" },
        { stepId: "q2", status: "held" },
      ],
    ),
    availabilityProbes("ch1.availability", ["p1", "p2"]),
    expectResult(
      {
        id: "ch1.unknown",
        title: "Unknown ids get a clear answer",
        rule: "An unknown slot returns UNKNOWN_SLOT; an unknown reservation returns UNKNOWN_RESERVATION.",
        concepts: ["invariants"],
        explanation: {
          why: "Clients build retry and support flows on these codes. A crash or a vague error sends them to the on-call engineer instead.",
          investigate: ["Check the lookups at the top of reserve and cancel."],
        },
      },
      [
        { stepId: "x1", expect: { error: "UNKNOWN_SLOT" } },
        { stepId: "x2", expect: { error: "UNKNOWN_RESERVATION" } },
      ],
    ),
  ],
};

// ---------------------------------------------------------------- Chapter 2

const ch2Scenario: ScenarioDef = {
  id: "booking.ch2",
  version: 1,
  title: "Duplicate delivery",
  requiredHandlers: ["reserve", "getReservation", "getAvailability", "handlePaymentEvent"],
  covers: ["The same payment event delivered two to four times", "Duplicates interleaved with other customers' events", "Seat counts after confirmation"],
  limitations: SIM_LIMITS,
  build(seed) {
    const r = rng(seed);
    const cap = seed === 1 ? 6 : r.int(5, 8);
    const [a, b] = seed === 1 ? CUSTOMERS : r.shuffle(CUSTOMERS);
    const cruise = slot("slot_cruise", cap, 4800);
    const evA = v1Payment(`evt_${seed === 1 ? "7f3a" : r.hex()}`, "payment.succeeded", "res_a", 2 * 4800);
    const evB = v1Payment(`evt_${seed === 1 ? "91c0" : r.hex()}`, "payment.succeeded", "res_b", 4800);
    const extraA = seed === 1 ? 2 : r.int(1, 3);
    const s = new Steps()
      .reserve("a1", a, cruise, 2, "res_a")
      .reserve("b1", b, cruise, 1, "res_b")
      .deliver("ea1", evA, eventLabel(evA))
      .deliver("ea2", evA, eventLabel(evA, "Provider redelivers"))
      .deliver("eb1", evB, eventLabel(evB));
    for (let k = 3; k <= extraA + 1; k++) s.deliver(`ea${k}`, evA, eventLabel(evA, "Provider redelivers"));
    s.deliver("eb2", evB, eventLabel(evB, "Provider redelivers"))
      .getReservation("qa", "res_a")
      .getReservation("qb", "res_b")
      .availability("p1", cruise);
    return { startTime: START_TIME, tickMs: 1000, seedState: slotsState(cruise), steps: s.list, faults: [] };
  },
  checks: [
    emailCount(
      {
        id: "ch2.one-email",
        title: "One confirmation email per booking",
        rule: "Each paid reservation receives exactly one \"booking-confirmed\" email, however many times the event is delivered.",
        concepts: ["idempotency"],
        explanation: {
          why: "Payment providers deliver at least once. Without deduplication every network hiccup on their side becomes another email to your customer.",
          investigate: [
            "Open a duplicate delivery in the timeline and look at its effects.",
            "Decide what makes a delivery a duplicate: the event id, the reservation's state, or a key the email provider understands.",
          ],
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
        id: "ch2.one-ledger",
        title: "One ledger entry per payment",
        rule: "Each payment is posted to the finance ledger exactly once, with the paid amount.",
        concepts: ["idempotency"],
        explanation: {
          why: "A duplicated ledger entry is revenue you did not earn. Someone in finance will spend a day reconciling it.",
          investigate: ["Count ledger effects per reservation in the timeline.", "The ledger accepts an optional idempotencyKey, but your own records can also tell you an event was already handled."],
        },
      },
      [
        { reservationId: "res_a", who: "res_a", expected: 1, amountCents: 9600 },
        { reservationId: "res_b", who: "res_b", expected: 1, amountCents: 4800 },
      ],
    ),
    statusProbes(
      {
        id: "ch2.confirmed",
        title: "Paid reservations are confirmed",
        rule: "After payment.succeeded, getReservation reports status \"confirmed\".",
        concepts: ["state-machines"],
        explanation: { why: "Deduplication must not swallow the first delivery.", investigate: ["Check the first delivery of each event."] },
      },
      [
        { stepId: "qa", status: "confirmed" },
        { stepId: "qb", status: "confirmed" },
      ],
    ),
    allAcknowledged("ch2.acked", ["idempotency"]),
    availabilityProbes("ch2.seats", ["p1"], {
      why: "Confirming a held reservation must not count its seats twice.",
    }),
  ],
};

// ---------------------------------------------------------------- Chapter 3

const ch3Scenario: ScenarioDef = {
  id: "booking.ch3",
  version: 1,
  title: "Events out of order",
  requiredHandlers: ["reserve", "cancel", "getReservation", "getAvailability", "handlePaymentEvent"],
  covers: [
    "A stale payment failure delivered after the successful retry",
    "A payment delivered after the customer cancelled, then delivered again",
    "A genuine failure that the customer must hear about",
  ],
  limitations: SIM_LIMITS,
  build(seed) {
    const r = rng(seed);
    const [a, b, c] = seed === 1 ? CUSTOMERS : r.shuffle(CUSTOMERS);
    const kayak = slot("slot_kayak", 5, 6500);
    const id = (fixed: string) => `evt_${seed === 1 ? fixed : r.hex()}`;
    const a1 = v1Payment(id("a101"), "payment.failed", "res_a", 13000, 1, START_TIME + 10_000);
    const a2 = v1Payment(id("a202"), "payment.succeeded", "res_a", 13000, 2, START_TIME + 40_000);
    const c1 = v1Payment(id("c101"), "payment.failed", "res_c", 6500, 1, START_TIME + 12_000);
    const b1 = v1Payment(id("b101"), "payment.succeeded", "res_b", 6500, 1, START_TIME + 20_000);
    const s = new Steps()
      .reserve("a1", a, kayak, 2, "res_a")
      .reserve("b1", b, kayak, 1, "res_b")
      .reserve("c1", c, kayak, 1, "res_c")
      .deliver("ea2", a2, eventLabel(a2))
      .deliver("ec1", c1, eventLabel(c1))
      .cancel("bx", "res_b", `${b.name} gives up waiting and cancels res_b`)
      .deliver("ea1", a1, `${eventLabel(a1)}, delayed in the provider's queue`)
      .deliver("eb1", b1, `${eventLabel(b1)}, arriving after the cancellation`)
      .deliver("eb1b", b1, eventLabel(b1, "Provider redelivers"))
      .getReservation("qa", "res_a")
      .getReservation("qb", "res_b")
      .getReservation("qc", "res_c")
      .availability("p1", kayak);
    return { startTime: START_TIME, tickMs: 1000, seedState: slotsState(kayak), steps: s.list, faults: [] };
  },
  checks: [
    emailCount(
      {
        id: "ch3.stale-failure",
        title: "Stale failures do not reach confirmed customers",
        rule: "A payment.failed event for an attempt older than a successful payment changes nothing and sends no email.",
        concepts: ["ordering"],
        explanation: {
          why: "Telling a customer their payment failed after you confirmed their booking produces a support ticket at best and a second payment at worst.",
          investigate: [
            "Compare the attempt numbers on the two events for res_a.",
            "Ask what the reservation's current state already tells you before you apply an event.",
          ],
        },
      },
      "payment-failed",
      [{ reservationId: "res_a", who: "res_a (paid on attempt 2)", expected: 0 }],
    ),
    emailCount(
      {
        id: "ch3.failure-notified",
        title: "Real failures are still reported",
        rule: "A failed payment for a reservation that is still held sends one \"payment-failed\" email.",
        concepts: ["state-machines"],
        explanation: {
          why: "Ignoring every failure would pass the stale-event check and strand customers who need to try another card.",
          investigate: ["Check that your ordering rule still lets current failures through."],
        },
      },
      "payment-failed",
      [{ reservationId: "res_c", who: "res_c", expected: 1 }],
    ),
    statusProbes(
      {
        id: "ch3.final-states",
        title: "Each reservation ends in the right state",
        rule: "res_a stays confirmed, res_b stays cancelled, res_c stays held.",
        concepts: ["ordering", "state-machines"],
        explanation: {
          why: "An event describes something that happened earlier. Applying it blindly can move a reservation backwards.",
          investigate: ["Write down which transitions are legal from each status, and check every handler against that list."],
        },
      },
      [
        { stepId: "qa", status: "confirmed" },
        { stepId: "qb", status: "cancelled" },
        { stepId: "qc", status: "held" },
      ],
    ),
    refundCount(
      {
        id: "ch3.refund",
        title: "Late payments for cancelled bookings are refunded once",
        rule: "Money received for a cancelled reservation is refunded exactly once, for the amount paid. No confirmation email is sent.",
        concepts: ["reconciliation"],
        explanation: {
          why: "Ignoring the payment keeps money you are not entitled to; confirming it resurrects a booking the customer cancelled. Compensating is the honest option.",
          investigate: ["Find what happens to res_b's payment in the timeline.", "Make the refund safe to repeat: the event was delivered twice."],
        },
      },
      [{ reservationId: "res_b", who: "res_b", expected: 1, amountCents: 6500 }],
    ),
    emailCount(
      {
        id: "ch3.no-resurrection",
        title: "Cancelled bookings get no confirmation",
        rule: "No \"booking-confirmed\" email is sent for a reservation that was cancelled before its payment arrived.",
        concepts: ["ordering"],
        explanation: { why: "The customer cancelled. A confirmation tells them the opposite.", investigate: ["Check the status before confirming."] },
      },
      "booking-confirmed",
      [
        { reservationId: "res_b", who: "res_b", expected: 0 },
        { reservationId: "res_a", who: "res_a", expected: 1 },
      ],
    ),
    allAcknowledged("ch3.acked", ["ordering"]),
    availabilityProbes("ch3.seats", ["p1"]),
  ],
};

// ---------------------------------------------------------------- Chapter 4

const ch4Scenario: ScenarioDef = {
  id: "booking.ch4",
  version: 1,
  title: "Partial failure",
  requiredHandlers: ["reserve", "getReservation", "getAvailability", "handlePaymentEvent"],
  covers: [
    "The email provider fails after the reservation was confirmed",
    "The ledger write times out after the email was sent",
    "An outage that lasts for two deliveries",
    "A genuine duplicate after the event finally succeeded",
  ],
  limitations: [...SIM_LIMITS, "A failed dependency call throws a SimulatedServiceError inside your handler; nothing it did before the failure is undone unless you used ctx.db.transaction."],
  build(seed) {
    const r = rng(seed);
    const [a, b, c] = seed === 1 ? CUSTOMERS : r.shuffle(CUSTOMERS);
    const food = slot("slot_food", 8, 3900);
    const id = (fixed: string) => `evt_${seed === 1 ? fixed : r.hex()}`;
    const ea = v1Payment(id("4a01"), "payment.succeeded", "res_a", 2 * 3900);
    const eb = v1Payment(id("4b01"), "payment.succeeded", "res_b", 3 * 3900);
    const ec = v1Payment(id("4c01"), "payment.succeeded", "res_c", 3900);
    const outage = seed === 1 ? 2 : r.int(1, 3);
    const s = new Steps()
      .reserve("a1", a, food, 2, "res_a")
      .reserve("b1", b, food, 3, "res_b")
      .reserve("c1", c, food, 1, "res_c")
      .deliver("ea", ea, eventLabel(ea))
      .deliver("eb", eb, eventLabel(eb))
      .deliver("ec", ec, eventLabel(ec))
      .availability("p1", food)
      .availability("p2", food)
      .advance("t1", 30_000)
      .deliver("ea-dup", ea, eventLabel(ea, "Provider redelivers"))
      .availability("p3", food)
      .advance("t2", 30_000)
      .getReservation("qa", "res_a")
      .getReservation("qb", "res_b")
      .getReservation("qc", "res_c");
    const faults = [
      { capability: "email.send" as const, stepId: "ea", attempt: 1, code: "UNAVAILABLE", message: "Email provider returned 503 Service Unavailable" },
      { capability: "ledger.post" as const, stepId: "eb", attempt: 1, code: "TIMEOUT", message: "Ledger write timed out after 2 s" },
      ...Array.from({ length: outage }, (_, k) => ({
        capability: "email.send" as const,
        stepId: "ec",
        attempt: k + 1,
        code: "UNAVAILABLE",
        message: "Email provider returned 503 Service Unavailable",
      })),
    ];
    return { startTime: START_TIME, tickMs: 1000, seedState: slotsState(food), steps: s.list, faults };
  },
  checks: [
    emailCount(
      {
        id: "ch4.email-once",
        title: "Every customer gets exactly one confirmation",
        rule: "Despite failures and retries, each paid reservation ends with exactly one delivered \"booking-confirmed\" email: not zero, not two.",
        concepts: ["retry-safety"],
        explanation: {
          why: "Zero means a customer who paid has no confirmation; two means the retry repeated work that had already happened. Both come from the same question: what has this event already done?",
          investigate: [
            "Open each failed attempt and list the effects that happened before the failure.",
            "Check what your duplicate detection does on the retry of a half-finished event.",
            "Consider idempotency keys for effects, or recording progress per effect.",
          ],
        },
      },
      "booking-confirmed",
      [
        { reservationId: "res_a", who: "res_a (email failed once)", expected: 1 },
        { reservationId: "res_b", who: "res_b (ledger failed once)", expected: 1 },
        { reservationId: "res_c", who: "res_c (email outage)", expected: 1 },
      ],
    ),
    ledgerCount(
      {
        id: "ch4.ledger-once",
        title: "Every payment is posted once",
        rule: "Each payment produces exactly one ledger entry, even when a later step failed and the event was retried.",
        concepts: ["retry-safety"],
        explanation: {
          why: "Retrying a whole handler repeats every effect that already succeeded. The ledger does not know it is a retry unless you tell it.",
          investigate: ["Compare the ledger effects in the first and second attempts for res_a."],
        },
      },
      [
        { reservationId: "res_a", who: "res_a", expected: 1, amountCents: 7800 },
        { reservationId: "res_b", who: "res_b", expected: 1, amountCents: 11700 },
        { reservationId: "res_c", who: "res_c", expected: 1, amountCents: 3900 },
      ],
    ),
    statusProbes(
      {
        id: "ch4.confirmed",
        title: "All three bookings end confirmed",
        rule: "A dependency failure delays confirmation; it never loses it.",
        concepts: ["retry-safety"],
        explanation: { why: "The payment succeeded. Whatever failed afterwards is ours to finish.", investigate: ["Read back each reservation."] },
      },
      [
        { stepId: "qa", status: "confirmed" },
        { stepId: "qb", status: "confirmed" },
        { stepId: "qc", status: "confirmed" },
      ],
    ),
    allAcknowledged("ch4.acked", ["retry-safety"], {
      why: "A failure should ask for redelivery (throw or return { ack: false }); after the work is complete the delivery must be acknowledged so the provider stops.",
    }),
  ],
};

// ---------------------------------------------------------------- Chapter 5

const FRESH_MS = 30_000;
const BUDGET = 12;

const ch5Scenario: ScenarioDef = {
  id: "booking.ch5",
  version: 1,
  title: "Stale information",
  requiredHandlers: ["reserve", "cancel", "getAvailability", "getSlotSummary"],
  covers: [
    "26 listing views around bookings and a cancellation",
    "A slot that sells out while listings are cached",
    "Two slots with independent cache entries",
    "Views after two quiet minutes",
  ],
  limitations: [...SIM_LIMITS, "Steps are 5 simulated seconds apart in this chapter. The cache is a simulated key-value store with TTLs measured in simulated time."],
  build(seed) {
    const r = rng(seed);
    const [a, b, c, d, e] = seed === 1 ? CUSTOMERS : r.shuffle(CUSTOMERS);
    const sky = slot("slot_sky", 6, 3500);
    const lh = slot("slot_lighthouse", 4, 1500);
    const s = new Steps();
    let n = 0;
    const views = (sl: typeof sky, count: number) => {
      for (let k = 0; k < count; k++) s.summary(`ls${++n}`, sl);
    };
    views(sky, 3);
    s.reserve("ra", a, sky, 3, "res_a");
    views(sky, 4);
    s.reserve("rb", b, sky, 2, "res_b");
    views(sky, 3);
    s.cancel("xa", "res_a", `${a.name} cancels res_a`);
    views(sky, 4);
    s.reserve("rc", c, sky, 4, "res_c");
    views(sky, 2);
    s.reserve("rd", d, sky, 1, "res_d");
    views(sky, 2);
    views(lh, 2);
    s.reserve("re", e, lh, 2, "res_e");
    views(lh, 3);
    s.advance("t1", 120_000);
    views(sky, 2);
    views(lh, 1);
    return { startTime: START_TIME, tickMs: 5000, seedState: slotsState(sky, lh), steps: s.list, faults: [] };
  },
  checks: [
    listingFreshness("ch5.fresh", FRESH_MS),
    listingBudget("ch5.budget", BUDGET),
    noOverbooking("ch5.no-overbooking", {
      why: "A stale listing may tempt a customer to book a full slot. The booking path itself must never trust the listing cache.",
    }),
    expectResult(
      {
        id: "ch5.sold-out",
        title: "Booking decisions use current data",
        rule: "After the slot sells out, the next reserve returns SOLD_OUT even if a listing still shows free seats.",
        concepts: ["cache-consistency", "invariants"],
        explanation: {
          why: "Caches are for reads that tolerate staleness. Capacity decisions do not.",
          investigate: ["Check which data reserve uses to decide."],
        },
      },
      [
        { stepId: "rc", expect: { ok: true } },
        { stepId: "rd", expect: { error: "SOLD_OUT" } },
      ],
    ),
  ],
};

// ---------------------------------------------------------------- Chapter 6

const ch6Scenario: ScenarioDef = {
  id: "booking.ch6",
  version: 1,
  title: "Product evolution",
  requiredHandlers: ["reserve", "getReservation", "getAvailability", "handlePaymentEvent"],
  covers: [
    "Mobile v1 clients sending { seats }",
    "Web v2 clients sending { party }, with and without children",
    "Requests that send both fields and disagree",
    "v1 and v2 payment events, including the same event in both formats",
  ],
  limitations: SIM_LIMITS,
  build(seed) {
    const r = rng(seed);
    const [a, b, c, d, e] = seed === 1 ? CUSTOMERS : r.shuffle(CUSTOMERS);
    const cruise = slot("slot_cruise", 10, 5200);
    const id = (fixed: string) => `evt_${seed === 1 ? fixed : r.hex()}`;
    const ea = v1Payment(id("6a01"), "payment.succeeded", "res_a", 2 * 5200);
    const ebV2 = v2Payment(id("6b01"), "payment.succeeded", "res_b", 3 * 5200);
    const ebV1 = v1Payment(ebV2.id, "payment.succeeded", "res_b", 3 * 5200);
    const ec = v2Payment(id("6c01"), "payment.succeeded", "res_c", 5200);
    const body = (reservationId: string, who: typeof a, extra: Record<string, unknown>) => ({ reservationId, slotId: cruise.id, customerId: who.id, ...extra });
    const s = new Steps()
      .reserveBody("ra", body("res_a", a, { seats: 2 }), `${a.name} books 2 seats from the mobile app`, "Mobile app 4.2 (v1)")
      .reserveBody("rb", body("res_b", b, { party: { adults: 2, children: 1 } }), `${b.name} books 2 adults + 1 child on the web`, "Web checkout (v2)")
      .reserveBody("rc", body("res_c", c, { party: { adults: 1 } }), `${c.name} books 1 adult on the web (children omitted)`, "Web checkout (v2)")
      .reserveBody("rd", body("res_d", d, { seats: 3, party: { adults: 1, children: 1 } }), `${d.name}'s request says seats: 3 but the party adds up to 2`, "Partner API")
      .reserveBody("re", body("res_e", e, { party: { adults: 0, children: 0 } }), `${e.name}'s request has an empty party`, "Web checkout (v2)")
      .deliver("ea", ea, `${eventLabel(ea)} in the v1 format`)
      .deliver("eb", ebV2, `${eventLabel({ ...ebV2, attempt: 1 })} in the new v2 envelope`)
      .deliver("eb-v1", ebV1, `Provider replays ${ebV1.id} in the v1 format during its migration`)
      .deliver("ec", ec, `${eventLabel({ ...ec, attempt: 1 })} in the new v2 envelope`)
      .getReservation("qa", "res_a", "Mobile app reads res_a")
      .getReservation("qb", "res_b", "Mobile app reads res_b")
      .getReservation("qc", "res_c", "Web app reads res_c")
      .availability("p1", cruise);
    return { startTime: START_TIME, tickMs: 1000, seedState: slotsState(cruise), steps: s.list, faults: [] };
  },
  checks: [
    expectResult(
      {
        id: "ch6.both-formats",
        title: "Old and new clients can both book",
        rule: "reserve accepts { seats } from v1 clients and { party: { adults, children } } from v2 clients. children may be omitted.",
        concepts: ["compatibility"],
        explanation: {
          why: "Mobile users update slowly. Breaking the old format turns an app release into an outage for everyone who has not updated.",
          investigate: ["Normalise both request shapes at the edge, then keep one internal shape."],
        },
      },
      [
        { stepId: "ra", expect: { ok: true } },
        { stepId: "rb", expect: { ok: true } },
        { stepId: "rc", expect: { ok: true } },
      ],
    ),
    expectResult(
      {
        id: "ch6.conflicts",
        title: "Contradictory requests are rejected",
        rule: "If seats and party are both sent and disagree, or the party is empty, reserve returns INVALID_REQUEST.",
        concepts: ["compatibility", "invariants"],
        explanation: {
          why: "Guessing which field the client meant hides a client bug and books the wrong number of seats.",
          investigate: ["Decide which combinations are valid and reject the rest explicitly."],
        },
      },
      [
        { stepId: "rd", expect: { error: "INVALID_REQUEST" } },
        { stepId: "re", expect: { error: "INVALID_REQUEST" } },
      ],
    ),
    responseFields(
      {
        id: "ch6.responses",
        title: "Responses keep old fields and add new ones",
        rule: "getReservation keeps reservationId, slotId, customerId, seats and status, and adds party. v1 bookings report party as { adults: seats, children: 0 }.",
        concepts: ["compatibility"],
        explanation: {
          why: "Adding fields is safe; removing or renaming them breaks clients you cannot redeploy.",
          investigate: ["Compare each read-back response with what a v1 client reads."],
        },
      },
      ["qa", "qb", "qc"],
      ["reservationId", "slotId", "customerId", "seats", "status", "party"],
      {
        qa: { seats: 2, party: { adults: 2, children: 0 }, status: "confirmed" },
        qb: { seats: 3, party: { adults: 2, children: 1 }, status: "confirmed" },
        qc: { seats: 1, party: { adults: 1, children: 0 }, status: "confirmed" },
      },
    ),
    ledgerCount(
      {
        id: "ch6.v2-amounts",
        title: "Both event formats are understood",
        rule: "v1 events carry amountCents; v2 events carry data.amount.cents. Each payment is posted once with the right amount.",
        concepts: ["compatibility", "idempotency"],
        explanation: {
          why: "During a migration the provider sends both formats, sometimes for the same event. Your handler has to treat them as one event.",
          investigate: ["Normalise events before deduplicating, and deduplicate on the provider's event id."],
        },
      },
      [
        { reservationId: "res_a", who: "res_a (v1 event)", expected: 1, amountCents: 10400 },
        { reservationId: "res_b", who: "res_b (v2, replayed as v1)", expected: 1, amountCents: 15600 },
        { reservationId: "res_c", who: "res_c (v2 event)", expected: 1, amountCents: 5200 },
      ],
    ),
    emailCount(
      {
        id: "ch6.cross-format",
        title: "The same event in two formats is handled once",
        rule: "Each paid reservation receives exactly one \"booking-confirmed\" email across v1 and v2 deliveries.",
        concepts: ["idempotency", "compatibility"],
        explanation: {
          why: "A deduplication key built from the format, not the event, lets the migration double every effect.",
          investigate: ["Look at the key you use to recognise a processed event."],
        },
      },
      "booking-confirmed",
      [
        { reservationId: "res_a", who: "res_a", expected: 1 },
        { reservationId: "res_b", who: "res_b", expected: 1 },
        { reservationId: "res_c", who: "res_c", expected: 1 },
      ],
    ),
    availabilityProbes("ch6.seats", ["p1"]),
  ],
};

// ---------------------------------------------------------------- Track

export const CHAPTERS: Chapter[] = [
  {
    kind: "chapter",
    number: 1,
    id: "ch1",
    title: "First launch",
    focus: "Invariants, validation and state transitions",
    concepts: ["invariants", "state-machines"],
    minutes: 15,
    incident:
      "Tidewater Tours launched online booking on Friday. On Saturday morning, six people arrived for a four-seat harbour cruise, each holding a confirmation. The code is yours now.",
    requirements: [
      "reserve({ reservationId, slotId, customerId, seats }) holds seats and returns { ok: true, reservationId, status: \"held\" }.",
      "Never accept more seats than a slot's capacity. When there is not enough room, return { ok: false, error: \"SOLD_OUT\" }.",
      "seats must be a whole number from 1 to the slot's maxPartySize (8). Otherwise return INVALID_REQUEST.",
      "Unknown slots return UNKNOWN_SLOT. cancel on an unknown reservation returns UNKNOWN_RESERVATION.",
      "cancel moves a held reservation to \"cancelled\" and frees its seats.",
      "getAvailability({ slotId }) returns { slotId, available } and never a negative number.",
    ],
    newFiles: CHAPTER_NEW_FILES[1],
    scenario: ch1Scenario,
    hints: [
      { title: "Where to look", body: "Run the scenario and open the first reservation the timeline marks as pushing the slot past capacity. What did reserve check before accepting it?" },
      { title: "An approach", body: "In reserve, look up the slot, compute the seats already taken by non-cancelled reservations, and compare with the request before writing anything. Validate seats first: Number.isInteger(seats) && seats >= 1 && seats <= slot.maxPartySize." },
      { title: "Shared logic", body: "getAvailability already computes seats taken. Export that calculation from availability.js and import it in reservations.js so both answers come from one place." },
    ],
    preview: "A launch with real customers: overbooked tours, strange party sizes, and the first invariant the service must never break.",
    takeaways: [
      "An invariant is a promise the system keeps under every input, not only the inputs the UI sends.",
      "Validate before deciding; decide before writing.",
      "Cancellation is a state, so history stays explainable.",
    ],
  },
  {
    kind: "chapter",
    number: 2,
    id: "ch2",
    title: "Duplicate delivery",
    focus: "Idempotency and duplicate side effects",
    concepts: ["idempotency"],
    minutes: 15,
    incident:
      "Tidewater now takes payment through a provider that calls your webhook when a payment succeeds. A teammate wired it up and it worked in testing. This morning a customer forwarded three identical confirmation emails, and finance reports revenue that does not match the bank.",
    requirements: [
      "handlePaymentEvent(event) receives { id, type, reservationId, amountCents, attempt, occurredAt }.",
      "On payment.succeeded for a held reservation: set status \"confirmed\", post one ledger entry { kind: \"payment\", reservationId, amountCents } and send one email { to: customerId, template: \"booking-confirmed\", reservationId }.",
      "The provider delivers each event at least once. The same event id can arrive several times; its effects must happen once.",
      "Return { ack: true } once an event is handled (including duplicates). Throwing or returning { ack: false } asks the provider to redeliver.",
    ],
    newFiles: CHAPTER_NEW_FILES[2],
    newFilesNote: "Chapter 2 added src/payments.js, written by a teammate. Your reservation code is unchanged.",
    scenario: ch2Scenario,
    hints: [
      { title: "Where to look", body: "Open the second delivery of the first event in the timeline. Which effects did it produce, and what could the handler have known before producing them?" },
      { title: "Two families of answers", body: "You can remember which event ids you processed (a processedEvents table), make each effect idempotent with an idempotencyKey the downstream service understands, or derive it from the reservation's state. Each has a trade-off worth noting." },
    ],
    preview: "Payments arrive by webhook, and webhooks arrive more than once. Your first confirmed booking is about to be confirmed three times.",
    takeaways: [
      "At-least-once delivery is the normal case, not an edge case.",
      "Deduplicate on an identity the sender controls, such as the event id.",
      "Acknowledge duplicates; refusing them causes retry storms.",
    ],
  },
  {
    kind: "chapter",
    number: 3,
    id: "ch3",
    title: "Events out of order",
    focus: "Ordering, state-machine correctness and reconciliation",
    concepts: ["ordering", "reconciliation", "state-machines"],
    minutes: 20,
    incident:
      "Two complaints arrive in one morning. One customer paid on their second try and then got a 'your payment failed' email. Another cancelled a booking while their bank was slow, and the payment went through anyway. Nobody has refunded them.",
    requirements: [
      "Events may arrive in any order. Use the event's attempt number and the reservation's current status to decide what an event means.",
      "On payment.failed for a reservation that is still held, send one email { template: \"payment-failed\" }. Ignore failures that are older than a successful payment.",
      "A confirmed or cancelled reservation never moves back to held.",
      "If a payment succeeds for a cancelled reservation, keep it cancelled and refund it exactly once with ctx.payments.refund({ reservationId, amountCents }).",
    ],
    newFiles: {},
    scenario: ch3Scenario,
    hints: [
      { title: "Where to look", body: "Put the deliveries for res_a side by side. Which one describes the newer fact, and how could the handler tell?" },
      { title: "An approach", body: "Write the allowed transitions down (held → confirmed, held → cancelled) and make every handler check the current status first. For money that arrives too late, compensate with a refund, and make that refund safe to repeat." },
    ],
    preview: "The provider promises delivery, not order. A failure that happened first can arrive last.",
    takeaways: [
      "An event is a report about the past; check it against the present.",
      "Explicit state transitions make out-of-order input safe.",
      "When you cannot undo something, compensate, once.",
    ],
  },
  {
    kind: "chapter",
    number: 4,
    id: "ch4",
    title: "Partial failure",
    focus: "Recovery, retry safety and compensating behaviour",
    concepts: ["retry-safety"],
    minutes: 20,
    incident:
      "The email provider had a rough afternoon. Some customers who paid never got a confirmation. Others got two. The ledger had one timeout during the same window. Your duplicate handling from chapter 2 is about to meet its first retry.",
    requirements: [
      "Any dependency call (email, ledger, database) can throw a SimulatedServiceError. Earlier effects in the same handler are not undone, except database writes made inside ctx.db.transaction.",
      "If your handler cannot finish, throw or return { ack: false }; the provider redelivers the event a few steps later.",
      "Each paid reservation must end confirmed, with exactly one ledger entry and exactly one confirmation email.",
      "ctx.email.send and ctx.ledger.post accept an optional idempotencyKey; a repeated key returns the earlier result without a second effect.",
    ],
    newFiles: {},
    scenario: ch4Scenario,
    hints: [
      { title: "Where to look", body: "Open the first attempt for res_a and note exactly which effects happened before the failure. Then open the retry: what did your handler decide, and why?" },
      { title: "Two families of answers", body: "Make every effect safe to repeat (idempotency keys derived from the event or reservation), or record progress per effect and resume from it. Marking the whole event processed before its effects run is the trap." },
    ],
    preview: "Something fails halfway through. The retry will either finish the job or do half of it twice.",
    takeaways: [
      "A retry re-runs everything that already succeeded.",
      "Deduplicating whole events is not enough when events can half-finish.",
      "Idempotency keys turn retries into resumptions.",
    ],
  },
  {
    kind: "chapter",
    number: 5,
    id: "ch5",
    title: "Stale information",
    focus: "Cache invalidation and consistency",
    concepts: ["cache-consistency"],
    minutes: 20,
    incident:
      "A newsletter sent traffic up tenfold. Priya on the web team cached the listing endpoint and the database recovered. Now customers report tours showing seats that are gone, and one tour showing 'sold out' after a cancellation.",
    requirements: [
      "getSlotSummary({ slotId }) (in src/catalog.js) returns { slotId, title, priceCents, available } for the listing page.",
      `Product allows listings to lag reality by at most ${FRESH_MS / 1000} seconds of simulated time.`,
      `Database budget: in this scenario, at most ${BUDGET} getSlotSummary calls may read the database.`,
      "reserve must keep deciding from current data: no overbooking, whatever the listing says.",
    ],
    newFiles: CHAPTER_NEW_FILES[5],
    newFilesNote: "Chapter 5 added src/catalog.js, written by Priya on the web team. It calls your getAvailability.",
    scenario: ch5Scenario,
    hints: [
      { title: "Where to look", body: "Find the first listing marked stale and the write just before it. Which code changed availability, and what did it tell the cache?" },
      { title: "Two families of answers", body: "Invalidate (or update) the cache entry from every write that changes availability, or bound staleness with a TTL inside the 30 s promise. Check both against the database budget." },
    ],
    preview: "A teammate makes the listing page fast. The listing page starts telling customers things that stopped being true.",
    takeaways: [
      "A cache is a copy with a lifetime; decide who ends it.",
      "Invalidation couples writers to readers; TTLs trade freshness for simplicity.",
      "Never make a correctness decision from a cache that is allowed to be stale.",
    ],
  },
  {
    kind: "chapter",
    number: 6,
    id: "ch6",
    title: "Product evolution",
    focus: "Backward compatibility and migration strategy",
    concepts: ["compatibility"],
    minutes: 25,
    incident:
      "The web team ships a new checkout that books by party (adults and children). Forty percent of bookings still come from the old mobile app, which sends seats and reads seats. The same week, the payment provider moves to a v2 event envelope and replays some recent events in both formats during the switch.",
    requirements: [
      "reserve accepts v1 { seats } and v2 { party: { adults, children } }. children may be omitted (0). If both are sent and disagree, or the party totals 0, return INVALID_REQUEST.",
      "getReservation keeps every existing field (reservationId, slotId, customerId, seats, status) and adds party. v1 bookings report party { adults: seats, children: 0 }.",
      "handlePaymentEvent accepts v1 events and v2 events { id, type, apiVersion, data: { reservationId, amount: { cents, currency }, attempt } }.",
      "An event id is the same event in either format. Handle it once.",
    ],
    newFiles: {},
    scenario: ch6Scenario,
    hints: [
      { title: "Where to look", body: "Compare res_a's request with res_b's, and the two deliveries of res_b's payment. What is the same event or the same intent, written differently?" },
      { title: "An approach", body: "Normalise at the boundary: convert each request and each event into one internal shape before any business logic, and deduplicate on that internal shape's id. Add fields to responses; never remove them." },
    ],
    preview: "A new client and a new event format arrive while the old ones keep working. Nothing may break for anyone.",
    takeaways: [
      "Expand, migrate, then contract: in that order, and never all at once.",
      "Normalise external formats at the edge; keep one internal model.",
      "Identity outlives format: deduplicate on what the event is, not how it was written.",
    ],
  },
];

export const chapterByNumber = (n: number) => CHAPTERS.find((c) => c.number === n);
