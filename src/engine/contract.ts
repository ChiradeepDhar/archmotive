import type { HandlerName } from "./types";

/** Where the simulator looks for each handler. Users may add helper files freely. */
export const HANDLER_FILES: Record<HandlerName, string> = {
  reserve: "src/reservations.js",
  cancel: "src/reservations.js",
  getReservation: "src/reservations.js",
  getAvailability: "src/availability.js",
  handlePaymentEvent: "src/payments.js",
  getSlotSummary: "src/catalog.js",
};

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Returns a reason when a handler's return value breaks the documented response shape. */
export function contractViolation(handler: HandlerName, value: unknown): string | undefined {
  switch (handler) {
    case "reserve":
    case "cancel":
      if (!isObj(value) || typeof value.ok !== "boolean")
        return `${handler} must return an object with a boolean "ok" field.`;
      if (value.ok === false && typeof value.error !== "string")
        return `${handler} must include an "error" code string when ok is false.`;
      return;
    case "getReservation":
      if (value === null) return;
      if (!isObj(value) || typeof value.status !== "string")
        return `getReservation must return null or an object with a "status" field.`;
      return;
    case "getAvailability":
      if (value === null) return;
      if (!isObj(value) || typeof value.available !== "number")
        return `getAvailability must return null or an object with a numeric "available" field.`;
      return;
    case "getSlotSummary":
      if (value === null) return;
      if (!isObj(value) || typeof value.available !== "number")
        return `getSlotSummary must return null or an object with a numeric "available" field.`;
      return;
    case "handlePaymentEvent":
      if (!isObj(value) || typeof value.ack !== "boolean")
        return `handlePaymentEvent must return { ack: true } or { ack: false }.`;
      return;
  }
}
