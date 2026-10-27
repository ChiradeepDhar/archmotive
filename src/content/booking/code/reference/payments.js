/** Normalizes v1 and v2 provider events into one internal shape. Returns null for unknown shapes. */
export function normalizeEvent(raw) {
  if (!raw || typeof raw.id !== "string" || typeof raw.type !== "string") return null;
  if (raw.data && typeof raw.data === "object") {
    const d = raw.data;
    return {
      id: raw.id,
      type: raw.type,
      reservationId: d.reservationId,
      amountCents: d.amount ? d.amount.cents : undefined,
      attempt: d.attempt ?? 1,
    };
  }
  return { id: raw.id, type: raw.type, reservationId: raw.reservationId, amountCents: raw.amountCents, attempt: raw.attempt ?? 1 };
}

export function handlePaymentEvent(raw, ctx) {
  const event = normalizeEvent(raw);
  if (!event || typeof event.reservationId !== "string") {
    ctx.log("Ignoring malformed payment event", raw && raw.id);
    return { ack: true };
  }
  if (ctx.db.get("processedEvents", event.id)) return { ack: true };

  const reservation = ctx.db.get("reservations", event.reservationId);
  // The booking may not be visible yet. Asking for redelivery is safer than dropping the payment.
  if (!reservation) return { ack: false };

  if (event.type === "payment.succeeded") onSucceeded(event, reservation, ctx);
  else if (event.type === "payment.failed") onFailed(event, reservation, ctx);

  // Recorded last: if anything above throws, the provider redelivers and the keyed effects stay single.
  ctx.db.put("processedEvents", event.id, { type: event.type, reservationId: event.reservationId, at: ctx.clock.now() });
  return { ack: true };
}

function onSucceeded(event, reservation, ctx) {
  const paidByAnotherEvent = reservation.paidByEvent && reservation.paidByEvent !== event.id;
  if (reservation.status === "cancelled" || paidByAnotherEvent) {
    ctx.payments.refund({
      reservationId: reservation.id,
      amountCents: event.amountCents,
      reason: reservation.status === "cancelled" ? "reservation_cancelled" : "duplicate_charge",
      idempotencyKey: "refund:" + event.id,
    });
    return;
  }
  if (reservation.status !== "confirmed") {
    ctx.db.put("reservations", reservation.id, { ...reservation, status: "confirmed", paidByEvent: event.id });
  }
  ctx.ledger.post({ kind: "payment", reservationId: reservation.id, amountCents: event.amountCents, idempotencyKey: "ledger:" + event.id });
  ctx.email.send({
    to: reservation.customerId,
    template: "booking-confirmed",
    reservationId: reservation.id,
    idempotencyKey: "booking-confirmed:" + reservation.id,
  });
}

function onFailed(event, reservation, ctx) {
  // A failure only matters while the booking still waits for payment, and only if it is newer than what we know.
  if (reservation.status !== "held") return;
  if ((reservation.lastFailedAttempt ?? 0) >= event.attempt) return;
  ctx.db.put("reservations", reservation.id, { ...reservation, lastFailedAttempt: event.attempt });
  ctx.email.send({
    to: reservation.customerId,
    template: "payment-failed",
    reservationId: reservation.id,
    idempotencyKey: "payment-failed:" + event.id,
  });
}
