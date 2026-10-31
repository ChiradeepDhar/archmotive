// Runner boundaries: isolation, limits and error categories.
import { beforeAll, describe, expect, it } from "vitest";
import { newQuickJSWASMModule, type QuickJSWASMModule } from "quickjs-emscripten";
import { runScenario } from "@/engine/runner";
import type { BuiltScenario, ProjectFiles } from "@/engine/types";

let qjs: QuickJSWASMModule;
beforeAll(async () => {
  qjs = await newQuickJSWASMModule();
});

const built = (steps = 1, seed = 7): BuiltScenario => ({
  scenarioId: "test",
  scenarioVersion: 1,
  seed,
  startTime: Date.UTC(2026, 2, 14, 9),
  tickMs: 1000,
  seedState: { slots: { s1: { id: "s1", capacity: 2 } } },
  faults: [],
  requiredHandlers: ["reserve"],
  steps: Array.from({ length: steps }, (_, i) => ({
    id: `s${i}`,
    kind: "call" as const,
    handler: "reserve" as const,
    input: { reservationId: `r${i}`, slotId: "s1", seats: 1 },
    label: `step ${i}`,
  })),
});

const run = (src: string, b = built(), extra: ProjectFiles = {}) => runScenario(qjs, { "src/reservations.js": src, ...extra }, b);

describe("runner", () => {
  it("runs async handlers and relative imports", () => {
    const t = run(
      `import { ok } from './util';\nexport async function reserve() { await null; return ok(); }`,
      built(),
      { "src/util.js": "export const ok = () => ({ ok: true });" },
    );
    expect(t.status).toBe("completed");
    expect(t.steps[0].value).toEqual({ ok: true });
  });

  it("makes randomness and time deterministic per seed", () => {
    const src = `export function reserve() { return { ok: true, r: Math.random(), now: Date.now(), iso: new Date().toISOString() }; }`;
    const a = run(src, built(1, 7)).steps[0].value as { r: number; now: number; iso: string };
    const b = run(src, built(1, 7)).steps[0].value as { r: number; now: number };
    const c = run(src, built(1, 8)).steps[0].value as { r: number };
    expect(a.r).toBe(b.r);
    expect(a.r).not.toBe(c.r);
    expect(a.now).toBe(Date.UTC(2026, 2, 14, 9));
    expect(a.iso).toBe("2026-03-14T09:00:00.000Z");
  });

  it("gives learner code no host capabilities", () => {
    const t = run(
      `export function reserve() { return { ok: true, caps: [typeof fetch, typeof XMLHttpRequest, typeof indexedDB, typeof localStorage, typeof postMessage, typeof importScripts, typeof __host, typeof document] }; }`,
    );
    expect((t.steps[0].value as { caps: string[] }).caps.every((c) => c === "undefined")).toBe(true);
  });

  it("stops an infinite loop and recovers on the next run", () => {
    const loop = run(`export function reserve() { while (true) {} }`);
    expect(loop.status).toBe("limit_exceeded");
    expect(loop.limit?.kind).toBe("time");
    expect(run(`export function reserve() { return { ok: true }; }`).status).toBe("completed");
  });

  it("stops a loop at module top level", () => {
    const t = run(`for (;;) {}\nexport function reserve() { return { ok: true }; }`);
    expect(t.status).toBe("limit_exceeded");
  });

  // Filling 64 MB is real work: under a full parallel run on a slower machine it can pass 30 s.
  it("stops memory exhaustion", { timeout: 60_000 }, () => {
    const t = run(`export function reserve() { const a = []; for (;;) a.push(new Array(1e5).fill(1)); }`);
    expect(t.status).toBe("limit_exceeded");
    expect(["memory", "time"]).toContain(t.limit?.kind);
  });

  it("reports syntax errors as compile errors with a location", () => {
    // The parser reads "( {" as a destructured parameter and fails at "1" on line 2.
    const t = run(`export function reserve( {\n  return 1;\n}`);
    expect(t.status).toBe("compile_error");
    expect(t.diagnostics[0]).toMatchObject({ file: "src/reservations.js", line: 2, column: 11 });
    expect(t.steps).toHaveLength(0);
  });

  it("separates a thrown error from a wrong result", () => {
    const t = run(`export function reserve() { throw new TypeError("boom"); }`);
    expect(t.status).toBe("completed");
    expect(t.steps[0]).toMatchObject({ status: "threw", error: { name: "TypeError", message: "boom" } });
  });

  it("rejects package imports with a clear message", () => {
    const t = run(`import express from 'express';\nexport function reserve() { return { ok: true }; }`);
    expect(t.status).toBe("load_error");
    expect(t.loadError?.message).toMatch(/packages are not available/);
  });

  it("reports a missing handler as a contract error", () => {
    const t = run(`export function book() { return { ok: true }; }`);
    expect(t.status).toBe("contract_error");
    expect(t.contractErrors[0]).toMatch(/must export a function named reserve/);
  });

  it("caps log output", () => {
    const t = run(`export function reserve() { for (let i = 0; i < 1000; i++) console.log('x'.repeat(2000)); return { ok: true }; }`);
    expect(t.status).toBe("completed");
    expect(t.logsTruncated).toBe(true);
    const lines = t.steps.flatMap((s) => s.logs);
    expect(lines.length).toBeLessThanOrEqual(300);
    expect(lines.every((l) => l.text.length <= 501)).toBe(true);
  });

  it("stops runaway external effects", () => {
    const t = run(`export function reserve(_, ctx) { for (;;) ctx.email.send({ to: 'a', template: 't' }); }`);
    expect(t.status).toBe("limit_exceeded");
    expect(t.limit?.kind).toBe("output");
  });

  it("rejects oversized responses", () => {
    const t = run(`export function reserve() { return { ok: true, blob: 'x'.repeat(100000) }; }`);
    expect(t.steps[0].status).toBe("invalid");
    expect(t.steps[0].contractNote).toMatch(/limited to/);
  });

  it("rolls back database writes in a failed transaction but keeps external effects", () => {
    const t = run(
      `export function reserve(_, ctx) {\n  try { ctx.db.transaction(() => { ctx.db.put('t', 'a', { v: 1 }); ctx.email.send({ to: 'x', template: 'y' }); throw new Error('stop'); }); } catch {}\n  return { ok: true };\n}`,
    );
    expect(t.finalState.t?.a).toBeUndefined();
    expect(t.effects.filter((e) => e.status === "delivered")).toHaveLength(1);
  });
});
