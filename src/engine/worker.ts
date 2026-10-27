/// <reference lib="webworker" />
// Dedicated Worker that hosts QuickJS. User code runs inside a QuickJS runtime here,
// never in the page's JavaScript context, and only sees the simulated `ctx` API.
// Exercise logic (scenario builds and checks) runs in a separate QuickJS runtime: the judge.
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-singlefile-browser-release-sync";
import { regradeExercise, runExercise, type ExerciseOutcome } from "./exercise";
import { JudgeError, type ExerciseCode } from "./judge";
import { runScenario } from "./runner";
import type { BuiltScenario, ProjectFiles, RunTrace } from "./types";

export type WorkerRequest =
  | { type: "run"; id: number; files: ProjectFiles; builts: BuiltScenario[] }
  | { type: "run-exercise"; id: number; files: ProjectFiles; code: ExerciseCode; seeds: number[] }
  | { type: "regrade"; id: number; code: ExerciseCode; trace: RunTrace };
export type WorkerResponse =
  | { type: "result"; id: number; traces: RunTrace[] }
  | { type: "exercise-result"; id: number; outcomes: ExerciseOutcome[] }
  | { type: "judge-error"; id: number; message: string; kind: JudgeError["kind"] }
  | { type: "error"; id: number; message: string };

let modulePromise: Promise<QuickJSWASMModule> | null = null;
const getModule = () => (modulePromise ??= newQuickJSWASMModuleFromVariant(variant));

const reply = (msg: WorkerResponse) => (self as unknown as Worker).postMessage(msg);

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  try {
    const qjs = await getModule();
    if (msg.type === "run") {
      reply({ type: "result", id: msg.id, traces: msg.builts.map((b) => runScenario(qjs, msg.files, b)) });
    } else if (msg.type === "run-exercise") {
      reply({ type: "exercise-result", id: msg.id, outcomes: runExercise(qjs, msg.files, msg.code, msg.seeds).outcomes });
    } else if (msg.type === "regrade") {
      reply({ type: "exercise-result", id: msg.id, outcomes: [regradeExercise(qjs, msg.code, msg.trace)] });
    }
  } catch (err) {
    if (err instanceof JudgeError) reply({ type: "judge-error", id: msg.id, message: err.message, kind: err.kind });
    else reply({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
};
