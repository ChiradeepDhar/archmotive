// Payment webhooks. Duplicate deliveries are skipped by event id.
export function handlePaymentEvent(event, ctx) {
  if (ctx.db.get("processedEvents", event.id)) return { ack: true };
  const r = ctx.db.get("reservations", event.reservationId);
  if (!r) {
    ctx.log("Payment for unknown reservation, ignoring:", event.reservationId);
    return { ack: true };
  }
  if (event.type === "payment.succeeded" && r.status === "held") {
    ctx.db.put("reservations", r.id, { ...r, status: "confirmed" });
    ctx.ledger.post({ kind: "payment", reservationId: r.id, amountCents: event.amountCents, idempotencyKey: "ledger:" + event.id });
    ctx.email.send({ to: r.customerId, template: "booking-confirmed", reservationId: r.id, idempotencyKey: "confirmed:" + r.id });
  }
  ctx.db.put("processedEvents", event.id, { at: ctx.clock.now() });
  return { ack: true };
}
