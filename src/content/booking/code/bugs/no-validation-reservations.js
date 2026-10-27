// Incorrect variant: capacity is enforced, but party sizes are never validated.
import { availableSeats } from "./availability.js";

export function reserve(request, ctx) {
  const slot = ctx.db.get("slots", request.slotId);
  if (!slot) return { ok: false, error: "UNKNOWN_SLOT" };
  if (availableSeats(slot, ctx) < request.seats) return { ok: false, error: "SOLD_OUT" };
  ctx.db.put("reservations", request.reservationId, {
    id: request.reservationId,
    slotId: slot.id,
    customerId: request.customerId,
    seats: request.seats,
    status: "held",
  });
  return { ok: true, reservationId: request.reservationId, status: "held" };
}

export function cancel(request, ctx) {
  const r = ctx.db.get("reservations", request.reservationId);
  if (!r) return { ok: false, error: "UNKNOWN_RESERVATION" };
  ctx.db.put("reservations", r.id, { ...r, status: "cancelled" });
  return { ok: true, reservationId: r.id, status: "cancelled" };
}

export function getReservation(request, ctx) {
  const r = ctx.db.get("reservations", request.reservationId);
  return r ? { reservationId: r.id, slotId: r.slotId, customerId: r.customerId, seats: r.seats, status: r.status } : null;
}
