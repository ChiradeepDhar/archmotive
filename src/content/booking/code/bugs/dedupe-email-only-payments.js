// Incorrect variant: the email is deduplicated with a key, but the ledger entry is not.
export function handlePaymentEvent(event, ctx) {
  const r = ctx.db.get("reservations", event.reservationId);
  if (!r) return { ack: true };
  if (event.type === "payment.succeeded") {
    ctx.db.put("reservations", r.id, { ...r, status: "confirmed" });
    ctx.ledger.post({ kind: "payment", reservationId: r.id, amountCents: event.amountCents });
    ctx.email.send({ to: r.customerId, template: "booking-confirmed", reservationId: r.id, idempotencyKey: "confirm:" + r.id });
  }
  return { ack: true };
}
