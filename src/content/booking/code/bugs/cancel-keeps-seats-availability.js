// Incorrect variant: cancelled reservations still count against capacity.
export function availableSeats(slot, ctx) {
  const taken = ctx.db.list("reservations", { slotId: slot.id }).reduce((sum, r) => sum + r.seats, 0);
  return slot.capacity - taken;
}

export function getAvailability(request, ctx) {
  const slot = ctx.db.get("slots", request.slotId);
  if (!slot) return null;
  return { slotId: slot.id, available: Math.max(0, availableSeats(slot, ctx)) };
}
