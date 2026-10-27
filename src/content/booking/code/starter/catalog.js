// Added in chapter 5 by Priya from the web team: the listing page calls this on every view.
// "Cached for 10 minutes so the database stops melting. Should be fine — seats don't change that often."
import { getAvailability } from "./availability.js";

const TEN_MINUTES = 10 * 60 * 1000;

export function getSlotSummary(request, ctx) {
  const key = "slot-summary:" + request.slotId;
  const cached = ctx.cache.get(key);
  if (cached) return cached;

  const slot = ctx.db.get("slots", request.slotId);
  if (!slot) return null;

  const availability = getAvailability({ slotId: slot.id }, ctx);
  const summary = {
    slotId: slot.id,
    title: slot.title,
    priceCents: slot.priceCents,
    available: availability ? availability.available : 0,
  };
  ctx.cache.set(key, summary, TEN_MINUTES);
  return summary;
}
