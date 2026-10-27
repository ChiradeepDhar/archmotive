// Fixture vocabulary for the booking track. All names, companies and payments are fictional.
import type { DeliverStep, HandlerName, Step } from "@/engine/types";

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)],
    shuffle: <T>(arr: readonly T[]): T[] => {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
    hex: (n = 4) =>
      Array.from({ length: n }, () => Math.floor(next() * 16).toString(16)).join(""),
  };
}
export type Rng = ReturnType<typeof rng>;

export interface Customer {
  id: string;
  name: string;
}

export const CUSTOMERS: readonly Customer[] = [
  "Amara", "Bo", "Chidi", "Dana", "Elif", "Farid", "Greta", "Hiro", "Ines", "Jonas", "Kalani", "Leo", "Mira", "Nils",
].map((name) => ({ id: `cus_${name.toLowerCase()}`, name }));

export const SLOT_TITLES: Record<string, string> = {
  slot_cruise: "Harbour sunset cruise",
  slot_walk: "Old town food walk",
  slot_kayak: "Glacier kayak trip",
  slot_sky: "Night sky observatory tour",
  slot_lighthouse: "Lighthouse climb",
  slot_cycle: "Coastal cycling loop",
  slot_food: "Market kitchen class",
};

export const START_TIME = Date.UTC(2026, 2, 14, 9, 0, 0);

export interface SlotRecord {
  id: string;
  title: string;
  capacity: number;
  priceCents: number;
  maxPartySize: number;
  [k: string]: unknown;
}

export function slot(id: string, capacity: number, priceCents: number): SlotRecord {
  return { id, title: SLOT_TITLES[id] ?? id, capacity, priceCents, maxPartySize: 8 };
}

export function slotsState(...slots: SlotRecord[]) {
  return { slots: Object.fromEntries(slots.map((s) => [s.id, s])) };
}

/** Accumulates steps with readable labels. */
export class Steps {
  readonly list: Step[] = [];

  call(id: string, handler: HandlerName, input: unknown, label: string, opts: { actor?: string; probe?: boolean } = {}) {
    this.list.push({ id, kind: "call", handler, input, label, ...opts });
    return this;
  }

  reserve(id: string, who: Customer, s: SlotRecord, seats: unknown, reservationId: string, actor?: string) {
    const seatText = typeof seats === "number" ? `${seats} seat${seats === 1 ? "" : "s"}` : `seats: ${JSON.stringify(seats)}`;
    return this.call(id, "reserve", { reservationId, slotId: s.id, customerId: who.id, seats }, `${who.name} requests ${seatText} on ${s.title}`, { actor });
  }

  reserveBody(id: string, body: Record<string, unknown>, label: string, actor?: string) {
    return this.call(id, "reserve", body, label, { actor });
  }

  cancel(id: string, reservationId: string, label: string) {
    return this.call(id, "cancel", { reservationId }, label);
  }

  getReservation(id: string, reservationId: string, label = `Read back ${reservationId}`) {
    return this.call(id, "getReservation", { reservationId }, label, { probe: true });
  }

  availability(id: string, s: SlotRecord, label = `Check seats left on ${s.title}`) {
    return this.call(id, "getAvailability", { slotId: s.id }, label, { probe: true });
  }

  summary(id: string, s: SlotRecord, label = `Listing page shows ${s.title}`) {
    return this.call(id, "getSlotSummary", { slotId: s.id }, label, { actor: "Listing page" });
  }

  deliver(id: string, event: Record<string, unknown>, label: string, opts: Pick<DeliverStep, "retryAfter" | "maxAttempts"> = {}) {
    this.list.push({ id, kind: "deliver", handler: "handlePaymentEvent", event, label, ...opts });
    return this;
  }

  advance(id: string, ms: number, label = `${Math.round(ms / 1000)} seconds pass`) {
    this.list.push({ id, kind: "advance", ms, label });
    return this;
  }
}

export function v1Payment(
  id: string,
  type: "payment.succeeded" | "payment.failed",
  reservationId: string,
  amountCents: number,
  attempt = 1,
  occurredAt = START_TIME,
) {
  return { id, type, reservationId, amountCents, attempt, occurredAt: new Date(occurredAt).toISOString() };
}

export function v2Payment(
  id: string,
  type: "payment.succeeded" | "payment.failed",
  reservationId: string,
  amountCents: number,
  attempt = 1,
  occurredAt = START_TIME,
) {
  return {
    id,
    type,
    apiVersion: "2026-10-01",
    data: { reservationId, amount: { cents: amountCents, currency: "EUR" }, attempt, occurredAt: new Date(occurredAt).toISOString() },
  };
}

export const eventLabel = (e: { id: string; type: string; attempt?: number }, prefix = "Provider delivers") =>
  `${prefix} ${e.id} (${e.type}${e.attempt && e.attempt > 1 ? `, attempt ${e.attempt}` : ""})`;
