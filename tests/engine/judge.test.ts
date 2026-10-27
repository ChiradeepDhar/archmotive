import { beforeAll, describe, expect, it } from "vitest";
import { newQuickJSWASMModule, type QuickJSWASMModule } from "quickjs-emscripten";
import { runExercise } from "@/engine/exercise";
import { CHECK_FAILURE_PREFIX } from "@/engine/grade";
import { Judge, JudgeError, type ExerciseCode } from "@/engine/judge";
import { JUDGE_API_VERSION } from "@/engine/judge-runtime";
import { SAMPLE_CODE, SAMPLE_SOLUTION, SAMPLE_STARTER } from "../fixtures/sample-exercise";

let qjs: QuickJSWASMModule;
beforeAll(async () => {
  qjs = await newQuickJSWASMModule();
});

const withJudge = <T>(code: ExerciseCode, fn: (j: Judge) => T): T => {
  const j = Judge.open(qjs, code);
  try {
    return fn(j);
  } finally {
    j.dispose();
  }
};

describe("judge sandbox", () => {
  it("returns the scenario as data, without functions", () => {
    const meta = withJudge(SAMPLE_CODE, (j) => j.meta());
    expect(meta).toMatchObject({ id: "sample.capacity", version: 1, requiredHandlers: ["reserve"], covers: ["Capacity under concurrent requests"] });
    expect(meta.checks.map((c) => c.id)).toEqual(["sample.no-overbooking", "sample.broken-check"]);
    expect(JSON.stringify(meta)).not.toContain("evaluate");
  });

  it("builds deterministically, with the same keys and order as buildScenario", () => {
    const [a, b, odd] = withJudge(SAMPLE_CODE, (j) => [j.build(4), j.build(4), j.build(5)]);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(Object.keys(a).slice(0, 4)).toEqual(["scenarioId", "scenarioVersion", "seed", "requiredHandlers"]);
    expect(a.steps.map((s) => s.label)).not.toEqual(odd.steps.map((s) => s.label));
  });

  it("grades the starter as failing with evidence, and the solution as passing", () => {
    const starter = runExercise(qjs, SAMPLE_STARTER, SAMPLE_CODE, [2]).outcomes[0];
    expect(starter.result.verdict).toBe("failed");
    const check = starter.result.checks.find((c) => c.id === "sample.no-overbooking")!;
    expect(check.summary).toBe("Reached 3 seats with capacity 2.");
    expect(check.evidence).toEqual([{ seqs: [3], detail: "After step 3: 3 seats." }]);

    const solved = runExercise(qjs, SAMPLE_SOLUTION, SAMPLE_CODE, [2, 3]).outcomes;
    expect(solved.map((o) => o.result.verdict)).toEqual(["passed", "passed"]);
  });

  it("computes replay metrics from the exercise", () => {
    const { metrics } = runExercise(qjs, SAMPLE_STARTER, SAMPLE_CODE, [2]).outcomes[0];
    expect(metrics?.map((m) => [m.seq, m.value, m.tone])).toEqual([[1, 1, "ok"], [2, 2, "warn"], [3, 3, "bad"]]);
  });

  it("reports a throwing check exactly as the host grader does", () => {
    const o = runExercise(qjs, SAMPLE_SOLUTION, SAMPLE_CODE, [99]).outcomes[0];
    const broken = o.result.checks.find((c) => c.id === "sample.broken-check")!;
    expect(broken.status).toBe("failed");
    expect(broken.summary).toBe(`${CHECK_FAILURE_PREFIX}boom`);
  });

  it("does not evaluate checks when the learner's code fails to compile", () => {
    const o = runExercise(qjs, { "src/reservations.js": "export function reserve( {" }, SAMPLE_CODE, [1]).outcomes[0];
    expect(o.trace.status).toBe("compile_error");
    expect(o.result.checks.every((c) => c.status === "not_evaluated")).toBe(true);
    expect(o.metrics).toBeNull();
  });

  it("keeps learner code and exercise logic in separate runtimes", () => {
    const probe = {
      "src/reservations.js": `export function reserve() {
        return { ok: true, status: "held", judge: typeof globalThis.__judge, req: typeof require, define: typeof __define };
      }`,
    };
    const o = runExercise(qjs, probe, SAMPLE_CODE, [1]).outcomes[0];
    expect(o.trace.steps[0].value).toMatchObject({ judge: "undefined" });
  });

  it("refuses content built for a newer judge API, asking for an update", () => {
    const err = (() => {
      try {
        Judge.open(qjs, { ...SAMPLE_CODE, judgeApi: JUDGE_API_VERSION + 1 });
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(JudgeError);
    expect((err as JudgeError).kind).toBe("update");
  });

  it("stops exercise logic that never finishes", () => {
    const looping: ExerciseCode = { ...SAMPLE_CODE, entry: SAMPLE_CODE.entry.replace("build(seed) {", "build(seed) { for (;;) {}") };
    const j = Judge.open(qjs, looping, { memoryBytes: 32 * 1024 * 1024, stackBytes: 512 * 1024, callMs: 200 });
    try {
      const started = Date.now();
      expect(() => j.build(1)).toThrow(/did not finish within 200 ms/);
      expect(Date.now() - started).toBeLessThan(2000);
    } finally {
      j.dispose();
    }
  });

  it("names a missing module instead of failing silently", () => {
    expect(() => Judge.open(qjs, { ...SAMPLE_CODE, modules: {} })).toThrow(/Unknown module: @kit/);
  });

  it("rejects a module that does not export a scenario", () => {
    expect(() => Judge.open(qjs, { ...SAMPLE_CODE, entry: "exports.nothing = 1;" })).toThrow(/must export a scenario/);
  });
});
