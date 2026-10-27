import { getAvailability } from "./availability.js";

const HOUR = 60 * 60 * 1000;

export function getSlotSummary(req, ctx) {
  const key = "listing:" + req.slotId;
  const cached = ctx.cache.get(key);
  if (cached) return cached;
  const slot = ctx.db.get("slots", req.slotId);
  if (!slot) return null;
  const summary = { slotId: slot.id, title: slot.title, priceCents: slot.priceCents, available: getAvailability({ slotId: slot.id }, ctx).available };
  ctx.cache.set(key, summary, HOUR);
  return summary;
}
