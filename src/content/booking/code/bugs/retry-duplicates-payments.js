// Incorrect variant: marked processed only at the end (good), but the side effects are not
// safe to repeat, so a retry after a partial failure posts the ledger entry again.
export function handlePaymentEvent(event, ctx) {
  if (ctx.db.get("processedEvents", event.id)) return { ack: true };
  const r = ctx.db.get("reservations", event.reservationId);
  if (!r) return { ack: true };
  if (event.type === "payment.succeeded" && r.status !== "cancelled") {
    ctx.db.put("reservations", r.id, { ...r, status: "confirmed" });
    ctx.ledger.post({ kind: "payment", reservationId: r.id, amountCents: event.amountCents });
    ctx.email.send({ to: r.customerId, template: "booking-confirmed", reservationId: r.id });
  }
  ctx.db.put("processedEvents", event.id, { at: ctx.clock.now() });
  return { ack: true };
}
