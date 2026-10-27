// Harbour Desk team's booking service (used in daily drills).

const MAX_PARTY = 8;

function slotLoad(ctx, slotId, exceptId) {
  return ctx.db
    .list("reservations", { slotId })
    .filter((r) => r.status !== "cancelled" && r.id !== exceptId)
    .reduce((n, r) => n + r.seats, 0);
}

// "Upsert keeps it simple: the client owns the reservation id."
export function reserve(req, ctx) {
  if (typeof req.slotId !== "string" || typeof req.reservationId !== "string") return { ok: false, error: "INVALID_REQUEST" };
  const slot = ctx.db.get("slots", req.slotId);
  if (!slot) return { ok: false, error: "UNKNOWN_SLOT" };
  if (!Number.isInteger(req.seats) || req.seats < 1 || req.seats > MAX_PARTY) return { ok: false, error: "INVALID_REQUEST" };
  if (slotLoad(ctx, slot.id, req.reservationId) + req.seats > slot.capacity) return { ok: false, error: "SOLD_OUT" };
  ctx.db.put("reservations", req.reservationId, { id: req.reservationId, slotId: slot.id, customerId: req.customerId, seats: req.seats, status: "held" });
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
  return r ? { reservationId: r.id, slotId: r.slotId, customerId: r.customerId, seats: r.seats, status: r.status } : null;
}
