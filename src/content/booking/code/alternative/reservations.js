// Alternative valid implementation: a seat counter per slot, updated inside a transaction,
// and an explicit transition table. Proves the checks accept designs other than the reference.

const TRANSITIONS = { held: ["confirmed", "cancelled"], confirmed: [], cancelled: [] };

export function canTransition(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}

export function seatsRequested(req) {
  if (req.party !== undefined && req.party !== null) {
    const adults = req.party.adults;
    const children = req.party.children ?? 0;
    if (![adults, children].every((n) => Number.isInteger(n) && n >= 0)) return NaN;
    if (req.seats !== undefined && req.seats !== adults + children) return NaN;
    return adults + children;
  }
  return Number.isInteger(req.seats) ? req.seats : NaN;
}

const usageOf = (ctx, slotId) => ctx.db.get("slotUsage", slotId) || { slotId, seats: 0 };

export function reserve(req, ctx) {
  if (!req || typeof req.slotId !== "string" || typeof req.reservationId !== "string") {
    return { ok: false, error: "INVALID_REQUEST" };
  }
  const slot = ctx.db.get("slots", req.slotId);
  if (!slot) return { ok: false, error: "UNKNOWN_SLOT" };
  const seats = seatsRequested(req);
  if (!(seats >= 1 && seats <= slot.maxPartySize)) return { ok: false, error: "INVALID_REQUEST" };

  const prior = ctx.db.get("reservations", req.reservationId);
  if (prior) {
    const identical = prior.slotId === req.slotId && prior.seats === seats && prior.customerId === req.customerId;
    return identical
      ? { ok: true, reservationId: prior.id, status: prior.status }
      : { ok: false, error: "DUPLICATE_RESERVATION" };
  }

  return ctx.db.transaction(() => {
    const usage = usageOf(ctx, slot.id);
    if (usage.seats + seats > slot.capacity) return { ok: false, error: "SOLD_OUT" };
    ctx.db.put("slotUsage", slot.id, { ...usage, seats: usage.seats + seats });
    ctx.db.put("reservations", req.reservationId, {
      id: req.reservationId,
      slotId: slot.id,
      customerId: req.customerId,
      seats,
      adults: req.party ? req.party.adults : seats,
      children: req.party ? req.party.children ?? 0 : 0,
      status: "held",
    });
    return { ok: true, reservationId: req.reservationId, status: "held" };
  });
}

export function cancel(req, ctx) {
  const r = req && typeof req.reservationId === "string" ? ctx.db.get("reservations", req.reservationId) : null;
  if (!r) return { ok: false, error: "UNKNOWN_RESERVATION" };
  if (r.status === "cancelled") return { ok: true, reservationId: r.id, status: "cancelled" };
  if (!canTransition(r.status, "cancelled")) return { ok: false, error: "ALREADY_CONFIRMED" };
  ctx.db.transaction(() => {
    const usage = usageOf(ctx, r.slotId);
    ctx.db.put("slotUsage", r.slotId, { ...usage, seats: usage.seats - r.seats });
    ctx.db.put("reservations", r.id, { ...r, status: "cancelled" });
  });
  return { ok: true, reservationId: r.id, status: "cancelled" };
}

export function getReservation(req, ctx) {
  const r = req && typeof req.reservationId === "string" ? ctx.db.get("reservations", req.reservationId) : null;
  if (!r) return null;
  return {
    reservationId: r.id,
    slotId: r.slotId,
    customerId: r.customerId,
    seats: r.seats,
    party: { adults: r.adults, children: r.children },
    status: r.status,
  };
}
