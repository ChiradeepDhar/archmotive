// Reference implementation. Used to validate scenarios; never copied into a learner's project.
import { availableSeats } from "./availability.js";
import { invalidateSlotSummary } from "./catalog-cache.js";

const DEFAULT_MAX_PARTY = 8;

/** Accepts v1 `{ seats }` and v2 `{ party: { adults, children } }` bodies. Returns null when invalid. */
export function partyFromRequest(request) {
  const hasSeats = request.seats !== undefined;
  const hasParty = request.party !== undefined && request.party !== null;
  if (!hasSeats && !hasParty) return null;
  let party = null;
  if (hasParty) {
    const adults = request.party.adults;
    const children = request.party.children === undefined ? 0 : request.party.children;
    if (!Number.isInteger(adults) || !Number.isInteger(children) || adults < 0 || children < 0) return null;
    party = { adults, children };
  }
  if (hasSeats) {
    if (!Number.isInteger(request.seats)) return null;
    if (party && party.adults + party.children !== request.seats) return null;
    if (!party) party = { adults: request.seats, children: 0 };
  }
  return party;
}

export function reserve(request, ctx) {
  if (!request || typeof request.reservationId !== "string" || typeof request.slotId !== "string") {
    return { ok: false, error: "INVALID_REQUEST" };
  }
  const slot = ctx.db.get("slots", request.slotId);
  if (!slot) return { ok: false, error: "UNKNOWN_SLOT" };

  const party = partyFromRequest(request);
  const seats = party ? party.adults + party.children : 0;
  if (!party || seats < 1 || seats > (slot.maxPartySize ?? DEFAULT_MAX_PARTY)) {
    return { ok: false, error: "INVALID_REQUEST" };
  }

  const existing = ctx.db.get("reservations", request.reservationId);
  if (existing) {
    const sameRequest =
      existing.slotId === request.slotId && existing.customerId === request.customerId && existing.seats === seats;
    return sameRequest
      ? { ok: true, reservationId: existing.id, status: existing.status }
      : { ok: false, error: "DUPLICATE_RESERVATION" };
  }

  if (availableSeats(slot, ctx) < seats) return { ok: false, error: "SOLD_OUT" };

  ctx.db.put("reservations", request.reservationId, {
    id: request.reservationId,
    slotId: slot.id,
    customerId: request.customerId,
    seats,
    party,
    status: "held",
    createdAt: ctx.clock.now(),
  });
  invalidateSlotSummary(slot.id, ctx);
  return { ok: true, reservationId: request.reservationId, status: "held" };
}

export function cancel(request, ctx) {
  const reservation =
    request && typeof request.reservationId === "string" ? ctx.db.get("reservations", request.reservationId) : null;
  if (!reservation) return { ok: false, error: "UNKNOWN_RESERVATION" };
  if (reservation.status === "cancelled") return { ok: true, reservationId: reservation.id, status: "cancelled" };
  if (reservation.status !== "held") return { ok: false, error: "ALREADY_CONFIRMED" };

  ctx.db.put("reservations", reservation.id, { ...reservation, status: "cancelled", cancelledAt: ctx.clock.now() });
  invalidateSlotSummary(reservation.slotId, ctx);
  return { ok: true, reservationId: reservation.id, status: "cancelled" };
}

export function getReservation(request, ctx) {
  const r = request && typeof request.reservationId === "string" ? ctx.db.get("reservations", request.reservationId) : null;
  if (!r) return null;
  return {
    reservationId: r.id,
    slotId: r.slotId,
    customerId: r.customerId,
    seats: r.seats,
    party: r.party ?? { adults: r.seats, children: 0 },
    status: r.status,
  };
}
