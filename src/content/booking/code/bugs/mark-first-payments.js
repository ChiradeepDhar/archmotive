// Incorrect variant: the event is marked processed before its side effects run.
// A failure halfway through means the retry is skipped and the effect is lost.
export function handlePaymentEvent(event, ctx) {
  if (ctx.db.get("processedEvents", event.id)) return { ack: true };
  ctx.db.put("processedEvents", event.id, { at: ctx.clock.now() });
  const r = ctx.db.get("reservations", event.reservationId);
  if (!r) return { ack: true };
  if (event.type === "payment.succeeded" && r.status === "held") {
    ctx.db.put("reservations", r.id, { ...r, status: "confirmed" });
    ctx.ledger.post({ kind: "payment", reservationId: r.id, amountCents: event.amountCents });
    ctx.email.send({ to: r.customerId, template: "booking-confirmed", reservationId: r.id });
  }
  return { ack: true };
}
