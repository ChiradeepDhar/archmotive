// Listing endpoint. Always correct, because it always asks the database.
import { getAvailability } from "./availability.js";

export function getSlotSummary(req, ctx) {
  const slot = ctx.db.get("slots", req.slotId);
  if (!slot) return null;
  return { slotId: slot.id, title: slot.title, priceCents: slot.priceCents, available: getAvailability({ slotId: slot.id }, ctx).available };
}
