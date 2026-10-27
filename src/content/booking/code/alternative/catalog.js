import { getAvailability } from "./availability.js";

// No invalidation: listings may lag by up to 30 s, so a 20 s TTL stays inside the promise.
const FRESHNESS_MS = 20 * 1000;

export function getSlotSummary(req, ctx) {
  const key = "listing:" + req.slotId;
  const hit = ctx.cache.get(key);
  if (hit) return hit;
  const slot = ctx.db.get("slots", req.slotId);
  if (!slot) return null;
  const summary = {
    slotId: slot.id,
    title: slot.title,
    priceCents: slot.priceCents,
    available: getAvailability({ slotId: slot.id }, ctx).available,
  };
  ctx.cache.set(key, summary, FRESHNESS_MS);
  return summary;
}
