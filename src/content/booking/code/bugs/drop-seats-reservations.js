// Incorrect variant for chapter 6: accepts both request formats but renames the response
// field, so v1 mobile clients that read `seats` break.
import { reserve as referenceReserve, cancel as referenceCancel } from "./reservations-impl.js";

export const reserve = referenceReserve;
export const cancel = referenceCancel;

export function getReservation(request, ctx) {
  const r = ctx.db.get("reservations", request.reservationId);
  if (!r) return null;
  return { reservationId: r.id, slotId: r.slotId, customerId: r.customerId, party: r.party, status: r.status };
}
