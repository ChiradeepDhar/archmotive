// Tidewater Tours booking service — reservation commands.
// This version shipped on Friday. It works for the happy path.

export function reserve(request, ctx) {
  const slot = ctx.db.get("slots", request.slotId);
  if (!slot) return { ok: false, error: "UNKNOWN_SLOT" };

  const reservation = {
    id: request.reservationId,
    slotId: request.slotId,
    customerId: request.customerId,
    seats: request.seats,
    status: "held",
  };
  ctx.db.put("reservations", reservation.id, reservation);
  return { ok: true, reservationId: reservation.id, status: "held" };
}

export function cancel(request, ctx) {
  const reservation = ctx.db.get("reservations", request.reservationId);
  if (!reservation) return { ok: false, error: "UNKNOWN_RESERVATION" };

  ctx.db.put("reservations", reservation.id, { ...reservation, status: "cancelled" });
  return { ok: true, reservationId: reservation.id, status: "cancelled" };
}

export function getReservation(request, ctx) {
  const r = ctx.db.get("reservations", request.reservationId);
  if (!r) return null;
  return { reservationId: r.id, slotId: r.slotId, customerId: r.customerId, seats: r.seats, status: r.status };
}
