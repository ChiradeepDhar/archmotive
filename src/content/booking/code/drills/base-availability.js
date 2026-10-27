export function getAvailability(req, ctx) {
  const slot = ctx.db.get("slots", req.slotId);
  if (!slot) return null;
  const taken = ctx.db
    .list("reservations", { slotId: slot.id })
    .filter((r) => r.status !== "cancelled")
    .reduce((n, r) => n + r.seats, 0);
  return { slotId: slot.id, available: Math.max(0, slot.capacity - taken) };
}
