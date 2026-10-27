import { getAvailability } from "./availability.js";
import { slotSummaryKey } from "./catalog-cache.js";

// A long TTL is safe because reserve and cancel invalidate the entry.
const SUMMARY_TTL_MS = 10 * 60 * 1000;

export function getSlotSummary(request, ctx) {
  const key = slotSummaryKey(request.slotId);
  const cached = ctx.cache.get(key);
  if (cached) return cached;
  const slot = ctx.db.get("slots", request.slotId);
  if (!slot) return null;
  const availability = getAvailability({ slotId: slot.id }, ctx);
  const summary = { slotId: slot.id, title: slot.title, priceCents: slot.priceCents, available: availability.available };
  ctx.cache.set(key, summary, SUMMARY_TTL_MS);
  return summary;
}
