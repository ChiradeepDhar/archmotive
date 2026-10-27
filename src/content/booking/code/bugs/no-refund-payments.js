// Incorrect variant: ordering is respected, but a payment for a cancelled booking is silently kept.
export function handlePaymentEvent(event, ctx) {
  if (ctx.db.get("processedEvents", event.id)) return { ack: true };
  const r = ctx.db.get("reservations", event.reservationId);
  if (!r) return { ack: true };
  if (event.type === "payment.succeeded" && r.status === "held") {
    ctx.db.put("reservations", r.id, { ...r, status: "confirmed" });
    ctx.ledger.post({ kind: "payment", reservationId: r.id, amountCents: event.amountCents });
    ctx.email.send({ to: r.customerId, template: "booking-confirmed", reservationId: r.id });
  } else if (event.type === "payment.failed" && r.status === "held") {
    ctx.email.send({ to: r.customerId, template: "payment-failed", reservationId: r.id });
  }
  ctx.db.put("processedEvents", event.id, { at: ctx.clock.now() });
  return { ack: true };
}
