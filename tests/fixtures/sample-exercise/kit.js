// Test fixture: a tiny track kit, in the CommonJS form the content build publishes.
"use strict";
const { compact } = require("aftermerge:judge");

function seatsHeld(view) {
  let total = 0;
  const points = [];
  for (const r of view.records("reserve")) {
    if (r.status === "ok" && r.value && r.value.ok === true) {
      total += r.input.seats;
      points.push({ seq: r.seq, total });
    }
  }
  return points;
}

exports.seatsHeld = seatsHeld;

exports.capacityCheck = function (id, capacity) {
  return {
    id,
    title: "No slot is overbooked",
    rule: "Accepted seats never exceed capacity.",
    concepts: ["invariants"],
    explanation: { why: "Overbooking breaks a promise.", investigate: ["Check reserve."] },
    evaluate(view) {
      const over = seatsHeld(view).filter((p) => p.total > capacity);
      if (!over.length) return { passed: true, summary: "Within capacity." };
      return {
        passed: false,
        summary: `Reached ${over[0].total} seats with capacity ${capacity}.`,
        evidence: over.map((p) => ({ seqs: [p.seq], detail: `After step ${p.seq}: ${compact(p.total)} seats.` })),
      };
    },
  };
};
