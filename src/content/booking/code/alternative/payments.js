// Alternative valid implementation: no processed-events table and no idempotency keys.
// Each reservation records which steps of each event already happened, so a redelivery
// resumes where the previous attempt stopped.

function readEvent(raw) {
  if (!raw || typeof raw.id !== "string") return null;
  const isV2 = raw.apiVersion !== undefined && raw.data;
  const body = isV2 ? raw.data : raw;
  return {
    id: raw.id,
    type: raw.type,
    reservationId: body.reservationId,
    amountCents: isV2 ? body.amount && body.amount.cents : body.amountCents,
    attempt: body.attempt || 1,
  };
}

export function handlePaymentEvent(raw, ctx) {
  const e = readEvent(raw);
  if (!e || typeof e.reservationId !== "string") return { ack: true };
  let r = ctx.db.get("reservations", e.reservationId);
  if (!r) return { ack: false };

  const save = (changes) => {
    r = { ...r, ...changes };
    ctx.db.put("reservations", r.id, r);
  };
  const progress = { ...((r.events || {})[e.id] || {}) };
  const mark = (stepName) => {
    progress[stepName] = true;
    save({ events: { ...(r.events || {}), [e.id]: { ...progress } } });
  };
  if (progress.done) return { ack: true };

  if (e.type === "payment.succeeded") {
    const otherPayment = r.paidBy && r.paidBy !== e.id;
    if (r.status === "cancelled" || otherPayment) {
      if (!progress.refund) {
        ctx.payments.refund({ reservationId: r.id, amountCents: e.amountCents });
        mark("refund");
      }
    } else {
      if (r.status === "held") save({ status: "confirmed", paidBy: e.id });
      if (!progress.ledger) {
        ctx.ledger.post({ kind: "payment", reservationId: r.id, amountCents: e.amountCents });
        mark("ledger");
      }
      if (!progress.email) {
        ctx.email.send({ to: r.customerId, template: "booking-confirmed", reservationId: r.id });
        mark("email");
      }
    }
  } else if (e.type === "payment.failed") {
    const superseded = r.status !== "held" || (r.lastFailedAttempt || 0) >= e.attempt;
    if (!superseded && !progress.email) {
      ctx.email.send({ to: r.customerId, template: "payment-failed", reservationId: r.id });
      save({ lastFailedAttempt: e.attempt });
      mark("email");
    }
  }
  mark("done");
  return { ack: true };
}
