// Payment webhooks. Duplicate deliveries are skipped by event id.
export function handlePaymentEvent(event, ctx) {
  if (ctx.db.get("processedEvents", event.id)) return { ack: true };
  const r = ctx.db.get("reservations", event.reservationId);
  if (!r) return { ack: false };

  if (event.type === "payment.succeeded" && r.status !== "confirmed") {
    // Payment is the source of truth: if they paid, they are booked.
    ctx.db.put("reservations", r.id, { ...r, status: "confirmed" });
    ctx.ledger.post({ kind: "payment", reservationId: r.id, amountCents: event.amountCents, idempotencyKey: "ledger:" + event.id });
    ctx.email.send({ to: r.customerId, template: "booking-confirmed", reservationId: r.id, idempotencyKey: "confirmed:" + r.id });
  }
  ctx.db.put("processedEvents", event.id, { at: ctx.clock.now() });
  return { ack: true };
}
