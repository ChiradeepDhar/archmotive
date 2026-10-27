// Incorrect variant for the traffic budget: always fresh, but every listing view hits the database.
import { getAvailability } from "./availability.js";

export function getSlotSummary(request, ctx) {
  const slot = ctx.db.get("slots", request.slotId);
  if (!slot) return null;
  return { slotId: slot.id, title: slot.title, priceCents: slot.priceCents, available: getAvailability({ slotId: slot.id }, ctx).available };
}
