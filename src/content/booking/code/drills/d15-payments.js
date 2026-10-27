// Payment webhooks, now speaking both the v1 format and the v2 envelope.
function parse(raw) {
  if (raw.apiVersion) {
    return { key: "v2:" + raw.id, type: raw.type, reservationId: raw.data.reservationId, amountCents: raw.data.amount.cents };
  }
  return { key: "v1:" + raw.id, type: raw.type, reservationId: raw.reservationId, amountCents: raw.amountCents };
}

export function handlePaymentEvent(raw, ctx) {
  const event = parse(raw);
  if (ctx.db.get("processedEvents", event.key)) return { ack: true };
  const r = ctx.db.get("reservations", event.reservationId);
  if (!r) return { ack: false };
  if (event.type === "payment.succeeded" && r.status !== "cancelled") {
    ctx.db.put("reservations", r.id, { ...r, status: "confirmed" });
    ctx.ledger.post({ kind: "payment", reservationId: r.id, amountCents: event.amountCents });
    ctx.email.send({ to: r.customerId, template: "booking-confirmed", reservationId: r.id });
  }
  ctx.db.put("processedEvents", event.key, { at: ctx.clock.now() });
  return { ack: true };
}
