// Harbour Desk team's booking service, rewritten for the new web checkout,
// which sends { party: { adults, children } } instead of { seats }.

const MAX_PARTY = 8;

function slotLoad(ctx, slotId) {
  return ctx.db
    .list("reservations", { slotId })
    .filter((r) => r.status !== "cancelled")
    .reduce((n, r) => n + r.seats, 0);
}

export function reserve(req, ctx) {
  if (typeof req.slotId !== "string" || typeof req.reservationId !== "string") return { ok: false, error: "INVALID_REQUEST" };
  const slot = ctx.db.get("slots", req.slotId);
  if (!slot) return { ok: false, error: "UNKNOWN_SLOT" };
  const party = req.party;
  if (!party || !Number.isInteger(party.adults) || !Number.isInteger(party.children ?? 0)) return { ok: false, error: "INVALID_REQUEST" };
  const seats = party.adults + (party.children ?? 0);
  if (seats < 1 || seats > MAX_PARTY) return { ok: false, error: "INVALID_REQUEST" };
  if (ctx.db.get("reservations", req.reservationId)) return { ok: false, error: "DUPLICATE_RESERVATION" };
  if (slotLoad(ctx, slot.id) + seats > slot.capacity) return { ok: false, error: "SOLD_OUT" };
  ctx.db.put("reservations", req.reservationId, {
    id: req.reservationId,
    slotId: slot.id,
    customerId: req.customerId,
    seats,
    party: { adults: party.adults, children: party.children ?? 0 },
    status: "held",
  });
  return { ok: true, reservationId: req.reservationId, status: "held" };
}

export function cancel(req, ctx) {
  const r = ctx.db.get("reservations", req.reservationId);
  if (!r) return { ok: false, error: "UNKNOWN_RESERVATION" };
  if (r.status === "cancelled") return { ok: true, reservationId: r.id, status: "cancelled" };
  if (r.status !== "held") return { ok: false, error: "ALREADY_CONFIRMED" };
  ctx.db.put("reservations", r.id, { ...r, status: "cancelled" });
  return { ok: true, reservationId: r.id, status: "cancelled" };
}

export function getReservation(req, ctx) {
  const r = ctx.db.get("reservations", req.reservationId);
  return r ? { reservationId: r.id, slotId: r.slotId, customerId: r.customerId, party: r.party, status: r.status } : null;
}
