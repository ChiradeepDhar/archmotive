// Seats left on a slot = capacity minus seats on reservations that are not cancelled.

export function getAvailability(request, ctx) {
  const slot = ctx.db.get("slots", request.slotId);
  if (!slot) return null;

  const taken = ctx.db
    .list("reservations", { slotId: slot.id })
    .filter((r) => r.status !== "cancelled")
    .reduce((sum, r) => sum + r.seats, 0);

  return { slotId: slot.id, available: slot.capacity - taken };
}
