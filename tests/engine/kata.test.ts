// Kata runtimes: the same language-neutral scenarios mean the same thing in TypeScript, JavaScript
// and Python; compile errors, timeouts and wrong answers are reported distinctly; QuickJS stops
// endless loops and memory exhaustion.
import { beforeAll, describe, expect, it } from "vitest";
import { newQuickJSWASMModule, type QuickJSWASMModule } from "quickjs-emscripten";
import { loadPyodide } from "pyodide";
import { runJsKata } from "@/engine/kata/js";
import { runPythonKata, type PyodideLike } from "@/engine/kata/python";
import type { KataScenario } from "@/engine/kata/types";

let qjs: QuickJSWASMModule;
let py: PyodideLike;
beforeAll(async () => {
  qjs = await newQuickJSWASMModule();
  py = (await loadPyodide()) as unknown as PyodideLike;
}, 120_000);

const SCENARIOS: KataScenario[] = [
  { name: "counts up", steps: [{ new: [2] }, { call: "add", args: [3], expect: 5 }, { call: "add", args: [1], expect: 6 }] },
  { name: "reports state as JSON", steps: [{ new: [0] }, { call: "snapshot", expect: { total: 0, items: [] } }, { call: "add", args: [1] }, { call: "snapshot", expect: { items: [1], total: 1 } }] },
  { name: "distinguishes booleans from numbers", steps: [{ new: [0] }, { call: "isEmpty", expect: true }] },
];
const TS = `export class Counter {
  private items: number[] = [];
  constructor(private total: number) {}
  add(n: number): number { this.items.push(n); this.total += n; return this.total; }
  snapshot() { return { total: this.total, items: this.items }; }
  isEmpty(): boolean { return this.items.length === 0; }
}`;
const JS = TS.replace("private items: number[] = [];", "items = [];").replace("constructor(private total: number) {}", "constructor(total) { this.total = total; }").replace("add(n: number): number", "add(n)").replace("isEmpty(): boolean", "isEmpty()");
const PY = `class Counter:
    def __init__(self, total):
        self.total = total
        self.items = []
    def add(self, n):
        self.items.append(n)
        self.total += n
        return self.total
    def snapshot(self):
        return {"total": float(self.total), "items": list(self.items)}
    def isEmpty(self):
        return len(self.items) == 0
`;

describe("kata runtimes agree", () => {
  it("passes the same scenarios in TypeScript, JavaScript and Python", () => {
    for (const [language, source] of [["typescript", TS], ["javascript", JS]] as const) {
      const r = runJsKata(qjs, { language, source, className: "Counter", scenarios: SCENARIOS });
      expect(r.status, `${language}: ${JSON.stringify(r)}`).toBe("passed");
    }
    // Python returns a float total (1.0): integral floats equal integers, as in JSON.
    const p = runPythonKata(py, { source: PY, className: "Counter", scenarios: SCENARIOS });
    expect(p.status, JSON.stringify(p)).toBe("passed");
  });

  it("fails a wrong answer the same way in every language, naming the step", () => {
    const wrong: KataScenario[] = [{ name: "off by one", steps: [{ new: [0] }, { call: "add", args: [1], expect: 2 }] }];
    const ts = runJsKata(qjs, { language: "typescript", source: TS, className: "Counter", scenarios: wrong });
    const p = runPythonKata(py, { source: PY, className: "Counter", scenarios: wrong });
    for (const r of [ts, p]) {
      expect(r.status).toBe("failed");
      expect(r.scenarios[0]).toMatchObject({ status: "failed", step: 1 });
      expect(r.scenarios[0].message).toMatch(/add\(1\) returned 1, expected 2/);
    }
  });

  it("treats true and 1 as different values in every language", () => {
    const strict: KataScenario[] = [{ name: "boolean", steps: [{ new: [0] }, { call: "isEmpty", expect: 1 }] }];
    expect(runJsKata(qjs, { language: "javascript", source: JS, className: "Counter", scenarios: strict }).status).toBe("failed");
    expect(runPythonKata(py, { source: PY, className: "Counter", scenarios: strict }).status).toBe("failed");
  });
});

describe("kata runtime failures", () => {
  it("reports compile errors with a line, distinct from wrong answers", () => {
    const ts = runJsKata(qjs, { language: "typescript", source: "export class Counter {\n  add( {\n}", className: "Counter", scenarios: SCENARIOS });
    expect(ts.status).toBe("compile_error");
    expect(ts.line).toBeGreaterThan(0);
    const p = runPythonKata(py, { source: "class Counter:\n    def add(self\n", className: "Counter", scenarios: SCENARIOS });
    expect(p.status).toBe("compile_error");
    expect(p.line).toBeGreaterThan(0);
  });

  it("asks for the class when it is missing", () => {
    expect(runJsKata(qjs, { language: "javascript", source: "export const x = 1;", className: "Counter", scenarios: SCENARIOS }).message).toMatch(/Export a class named Counter/);
    expect(runPythonKata(py, { source: "x = 1", className: "Counter", scenarios: SCENARIOS }).message).toMatch(/Define a class named Counter/);
  });

  it("stops an endless loop and runaway memory in QuickJS, and caps printed output", () => {
    const loop = runJsKata(qjs, { language: "javascript", source: "export class Counter { constructor() { for (;;) {} } }", className: "Counter", scenarios: SCENARIOS, limits: { wallMs: 300, memoryBytes: 32e6, outputChars: 100 } });
    expect(loop.status).toBe("timeout");
    const memory = runJsKata(qjs, { language: "javascript", source: "export class Counter { constructor() { const a = []; for (;;) a.push(new Array(1e5).fill(1)); } }", className: "Counter", scenarios: SCENARIOS, limits: { wallMs: 5000, memoryBytes: 16e6, outputChars: 100 } });
    expect(["failed", "timeout"]).toContain(memory.status);
    const chatty = runJsKata(qjs, { language: "javascript", source: `${JS}\nfor (let i = 0; i < 1000; i++) console.log("line " + i);`, className: "Counter", scenarios: SCENARIOS, limits: { wallMs: 2000, memoryBytes: 32e6, outputChars: 100 } });
    expect(chatty.output.length).toBeLessThanOrEqual(120);
    // The memory case alone may use its 5 s wall limit, vitest's default timeout; allow for a busy machine.
  }, 30_000);

  it("gives the learner's code no host APIs", () => {
    const probe = runJsKata(qjs, {
      language: "javascript",
      source: `export class Counter { constructor() {} add() { return [typeof fetch, typeof require, typeof process, typeof globalThis.indexedDB].join(","); } }`,
      className: "Counter",
      scenarios: [{ name: "probe", steps: [{ new: [] }, { call: "add", expect: "undefined,undefined,undefined,undefined" }] }],
    });
    expect(probe.status, JSON.stringify(probe)).toBe("passed");
  });
});
