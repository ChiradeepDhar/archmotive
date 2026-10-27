// Added in chapter 2: webhooks from the payment provider.
// The provider delivers each event at least once and redelivers anything that
// does not come back with { ack: true }.
//
// Assumes reservations live in the "reservations" table, keyed by reservationId,
// with a "status" field. Adjust it if your project stores them differently.
import { getReservation } from "./reservations.js";

export function handlePaymentEvent(event, ctx) {
  const reservation = getReservation({ reservationId: event.reservationId }, ctx);
  if (!reservation) return { ack: true };

  if (event.type === "payment.succeeded") {
    const stored = ctx.db.get("reservations", event.reservationId);
    ctx.db.put("reservations", event.reservationId, { ...stored, status: "confirmed" });
    ctx.ledger.post({ kind: "payment", reservationId: event.reservationId, amountCents: event.amountCents });
    ctx.email.send({ to: reservation.customerId, template: "booking-confirmed", reservationId: event.reservationId });
  }

  return { ack: true };
}
