// Test fixture exercise. The real curriculum lives in the private content repository.
import type { ExerciseCode } from "@/engine/judge";
import type { ProjectFiles } from "@/engine/types";
import kit from "./kit.js?raw";
import scenario from "./scenario.js?raw";

export const SAMPLE_CODE: ExerciseCode = { judgeApi: 1, modules: { "@kit": kit }, entry: scenario };

const reserve = (guarded: boolean) => `export function reserve(request, ctx) {
  const slot = ctx.db.get("slots", request.slotId);
  if (!slot) return { ok: false, error: "UNKNOWN_SLOT" };
  ${guarded ? `const held = ctx.db.list("reservations").reduce((n, r) => n + r.seats, 0);
  if (held + request.seats > slot.capacity) return { ok: false, error: "SOLD_OUT" };` : ""}
  ctx.db.put("reservations", request.reservationId, { id: request.reservationId, seats: request.seats });
  return { ok: true, reservationId: request.reservationId, status: "held" };
}
`;

export const SAMPLE_STARTER: ProjectFiles = { "src/reservations.js": reserve(false) };
export const SAMPLE_SOLUTION: ProjectFiles = { "src/reservations.js": reserve(true) };
