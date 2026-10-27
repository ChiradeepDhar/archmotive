export function getAvailability(req, ctx) {
  const slot = req && typeof req.slotId === "string" ? ctx.db.get("slots", req.slotId) : null;
  if (!slot) return null;
  const usage = ctx.db.get("slotUsage", slot.id);
  return { slotId: slot.id, available: slot.capacity - (usage ? usage.seats : 0) };
}
