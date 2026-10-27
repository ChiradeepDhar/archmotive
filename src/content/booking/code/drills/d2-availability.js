export function getAvailability(req, ctx) {
  const slot = ctx.db.get("slots", req.slotId);
  if (!slot) return null;
  const counter = ctx.db.get("seatCounters", slot.id) || { taken: 0 };
  return { slotId: slot.id, available: slot.capacity - counter.taken };
}
