import { beforeAll, describe, expect, it } from "vitest";
import { newQuickJSWASMModule, type QuickJSWASMModule } from "quickjs-emscripten";
import { runExercise, type ExerciseOutcome } from "@/engine/exercise";
import { alignSteps, buildReplay, stateAt } from "@/workspace/replay/frames";
import { SAMPLE_CODE, SAMPLE_SOLUTION, SAMPLE_STARTER } from "../fixtures/sample-exercise";

let qjs: QuickJSWASMModule;
let starter: ExerciseOutcome;
let solved: ExerciseOutcome;
beforeAll(async () => {
  qjs = await newQuickJSWASMModule();
  starter = runExercise(qjs, SAMPLE_STARTER, SAMPLE_CODE, [2]).outcomes[0];
  solved = runExercise(qjs, SAMPLE_SOLUTION, SAMPLE_CODE, [2]).outcomes[0];
});

describe("incident replay", () => {
  it("has one frame per executed step, in order, with what came in and what went out", () => {
    const { frames } = buildReplay(starter.trace, starter.result, starter.metrics);
    expect(frames.map((f) => [f.seq, f.source, f.handler, f.file, f.outcome])).toEqual([
      [1, "clients", "reserve", "src/reservations.js", "ok"],
      [2, "clients", "reserve", "src/reservations.js", "ok"],
      [3, "clients", "reserve", "src/reservations.js", "ok"],
    ]);
    expect(frames[0].label).toBe("Amara requests 1 seat");
    expect(frames[0].response).toContain('"status":"held"');
  });

  it("marks where the failed checks point, so the replay can jump to where it broke", () => {
    const replay = buildReplay(starter.trace, starter.result, starter.metrics);
    expect(replay.frames[2].failing).toEqual(["No slot is overbooked"]);
    expect(replay.firstFailure).toBe(2);
    expect(buildReplay(solved.trace, solved.result, solved.metrics).firstFailure).toBeNull();
  });

  it("shows business rejections as rejections, not errors", () => {
    const { frames } = buildReplay(solved.trace, solved.result, solved.metrics);
    expect(frames.map((f) => f.outcome)).toEqual(["ok", "ok", "rejected"]);
    expect(frames[2].response).toContain("SOLD_OUT");
  });

  it("records database work per step and carries gauges forward", () => {
    const { frames, nodes } = buildReplay(starter.trace, starter.result, starter.metrics);
    expect(nodes).toEqual(["clients", "service", "db"]);
    expect(frames[0].dbWrites).toEqual([expect.objectContaining({ table: "reservations", op: "insert", rolledBack: false })]);
    expect(frames.map((f) => f.metrics.map((m) => `${m.value}/${m.max} ${m.tone}`))).toEqual([["1/2 ok"], ["2/2 warn"], ["3/2 bad"]]);
  });

  it("time-travels the database: state after the last step equals the run's final state", () => {
    const last = starter.trace.steps.at(-1)!.seq;
    expect(stateAt(starter.built, starter.trace, last)).toEqual(starter.trace.finalState);
    expect(Object.keys(stateAt(starter.built, starter.trace, 1).reservations ?? {})).toHaveLength(1);
    expect(stateAt(starter.built, starter.trace, 0)).toEqual(starter.built.seedState);
  });

  it("ignores writes that were rolled back", () => {
    const trace = structuredClone(starter.trace);
    trace.steps[0].dbChanges[0].rolledBack = true;
    expect(Object.keys(stateAt(starter.built, trace, 1).reservations ?? {})).toHaveLength(0);
  });

  it("aligns two runs of the same scenario step by step, even when one retried more", () => {
    const a = structuredClone(starter.trace);
    const b = structuredClone(solved.trace);
    expect(alignSteps(a, b)).toEqual([0, 1, 2]);
    // b redelivered its second step once more: a's third step still pairs with b's third request.
    b.steps.splice(2, 0, { ...b.steps[1], seq: 99, attempt: 2 });
    expect(alignSteps(a, b)).toEqual([0, 1, 3]);
  });

  it("copes with a run that never started (compile error)", () => {
    const broken = runExercise(qjs, { "src/reservations.js": "export function reserve( {" }, SAMPLE_CODE, [1]).outcomes[0];
    const replay = buildReplay(broken.trace, broken.result, broken.metrics);
    expect(replay.frames).toEqual([]);
    expect(replay.firstFailure).toBeNull();
  });
});
