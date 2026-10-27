// Stand-in used to model the project before chapter 5: writes do not touch the listing cache.
export const slotSummaryKey = (slotId) => "slot-summary:" + slotId;
export function invalidateSlotSummary() {}
