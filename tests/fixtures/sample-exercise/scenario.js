// Test fixture: one exercise module. Requires the kit by the name the exercise version maps.
"use strict";
const kit = require("@kit");

const CAPACITY = 2;

exports.scenario = {
  id: "sample.capacity",
  version: 1,
  title: "Two seats, three requests",
  requiredHandlers: ["reserve"],
  build(seed) {
    const who = ["Amara", "Bo", "Chidi"];
    const order = seed % 2 === 0 ? [0, 1, 2] : [2, 0, 1];
    return {
      startTime: Date.UTC(2026, 0, 1),
      tickMs: 1000,
      seedState: { slots: { s1: { id: "s1", capacity: CAPACITY } } },
      steps: order.map((i, n) => ({
        id: `r${n + 1}`,
        kind: "call",
        handler: "reserve",
        input: { reservationId: `res_${i}`, slotId: "s1", customerId: `cus_${i}`, seats: 1 },
        label: `${who[i]} requests 1 seat`,
      })),
      faults: [],
    };
  },
  checks: [
    kit.capacityCheck("sample.no-overbooking", CAPACITY),
    {
      id: "sample.broken-check",
      title: "A check that throws",
      rule: "Used to test error handling.",
      concepts: ["invariants"],
      explanation: { why: "Tests.", investigate: ["Nothing."] },
      evaluate(view) {
        if (view.built.seed === 99) throw new Error("boom");
        return { passed: true, summary: "Fine." };
      },
    },
  ],
  covers: ["Capacity under concurrent requests"],
  limitations: ["Fixture only."],
};

exports.visualMetrics = function (view) {
  return kit.seatsHeld(view).map((p) => ({
    seq: p.seq,
    id: "s1",
    label: "Seats held",
    value: p.total,
    max: CAPACITY,
    tone: p.total > CAPACITY ? "bad" : p.total === CAPACITY ? "warn" : "ok",
  }));
};
