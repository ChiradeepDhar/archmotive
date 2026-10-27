export const slotSummaryKey = (slotId) => "slot-summary:" + slotId;

/** Called by every write that changes availability, so cached listings never outlive the truth. */
export function invalidateSlotSummary(slotId, ctx) {
  ctx.cache.delete(slotSummaryKey(slotId));
}
