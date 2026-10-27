export function availableSeats(slot, ctx) {
  const taken = ctx.db
    .list("reservations", { slotId: slot.id })
    .filter((r) => r.status === "held" || r.status === "confirmed")
    .reduce((sum, r) => sum + r.seats, 0);
  return slot.capacity - taken;
}

export function getAvailability(request, ctx) {
  const slot = request && typeof request.slotId === "string" ? ctx.db.get("slots", request.slotId) : null;
  if (!slot) return null;
  return { slotId: slot.id, available: Math.max(0, availableSeats(slot, ctx)) };
}
