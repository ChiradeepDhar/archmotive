// Harbour Desk team's booking service. Seats are tracked with a counter per slot
// so availability is a single read.

const MAX_PARTY = 8;
const usage = (ctx, slotId) => ctx.db.get("seatCounters", slotId) || { taken: 0 };

export function reserve(req, ctx) {
  if (typeof req.slotId !== "string" || typeof req.reservationId !== "string") return { ok: false, error: "INVALID_REQUEST" };
  const slot = ctx.db.get("slots", req.slotId);
  if (!slot) return { ok: false, error: "UNKNOWN_SLOT" };
  if (!Number.isInteger(req.seats) || req.seats < 1 || req.seats > MAX_PARTY) return { ok: false, error: "INVALID_REQUEST" };
  if (ctx.db.get("reservations", req.reservationId)) return { ok: false, error: "DUPLICATE_RESERVATION" };

  const counter = usage(ctx, slot.id);
  if (counter.taken + req.seats > slot.capacity) return { ok: false, error: "SOLD_OUT" };
  ctx.db.put("seatCounters", slot.id, { taken: counter.taken + req.seats });
  ctx.db.put("reservations", req.reservationId, { id: req.reservationId, slotId: slot.id, customerId: req.customerId, seats: req.seats, status: "held" });
  return { ok: true, reservationId: req.reservationId, status: "held" };
}

export function cancel(req, ctx) {
  const r = ctx.db.get("reservations", req.reservationId);
  if (!r) return { ok: false, error: "UNKNOWN_RESERVATION" };
  if (r.status === "confirmed") return { ok: false, error: "ALREADY_CONFIRMED" };
  const counter = usage(ctx, r.slotId);
  ctx.db.put("seatCounters", r.slotId, { taken: counter.taken - r.seats });
  ctx.db.put("reservations", r.id, { ...r, status: "cancelled" });
  return { ok: true, reservationId: r.id, status: "cancelled" };
}

export function getReservation(req, ctx) {
  const r = ctx.db.get("reservations", req.reservationId);
  return r ? { reservationId: r.id, slotId: r.slotId, customerId: r.customerId, seats: r.seats, status: r.status } : null;
}
