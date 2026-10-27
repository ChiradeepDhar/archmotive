// Payment webhooks. Marked processed only after everything succeeded, so a failure is retried.
export function handlePaymentEvent(event, ctx) {
  if (ctx.db.get("processedEvents", event.id)) return { ack: true };
  const r = ctx.db.get("reservations", event.reservationId);
  if (!r) return { ack: false };
  if (event.type === "payment.succeeded" && r.status !== "cancelled") {
    ctx.db.put("reservations", r.id, { ...r, status: "confirmed" });
    // Tell the customer first; finance can wait a few milliseconds.
    ctx.email.send({ to: r.customerId, template: "booking-confirmed", reservationId: r.id });
    ctx.ledger.post({ kind: "payment", reservationId: r.id, amountCents: event.amountCents, idempotencyKey: "ledger:" + event.id });
  }
  ctx.db.put("processedEvents", event.id, { at: ctx.clock.now() });
  return { ack: true };
}
