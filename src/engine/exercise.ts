import type { QuickJSWASMModule } from "quickjs-emscripten-core";
import { gradeWith, type GradeResult } from "./grade";
import { Judge, type ExerciseCode, type VisualMetric } from "./judge";
import { runScenario } from "./runner";
import type { ScenarioMeta } from "./scenario";
import type { BuiltScenario, ProjectFiles, RunTrace } from "./types";

export interface ExerciseOutcome {
  built: BuiltScenario;
  trace: RunTrace;
  result: GradeResult;
  /** Replay gauges, when the run completed and the exercise defines them. */
  metrics: VisualMetric[] | null;
}

/**
 * Builds each seed's scenario in the judge, runs the learner's code against it in its own
 * sandbox, then grades the observations in the judge. Two runtimes, never shared.
 */
export function runExercise(
  qjs: QuickJSWASMModule,
  files: ProjectFiles,
  code: ExerciseCode,
  seeds: number[],
): { meta: ScenarioMeta; outcomes: ExerciseOutcome[] } {
  const judge = Judge.open(qjs, code);
  try {
    const meta = judge.meta();
    const outcomes = seeds.map((seed) => {
      const built = judge.build(seed);
      const trace = runScenario(qjs, files, built);
      const result = gradeWith(meta, trace, () => judge.evaluate(trace, built));
      const metrics = trace.status === "completed" ? judge.metrics(trace, built) : null;
      return { built, trace, result, metrics };
    });
    return { meta, outcomes };
  } finally {
    judge.dispose();
  }
}

/** Re-grades a saved trace: the scenario is rebuilt in the judge from the trace's own seed. */
export function regradeExercise(qjs: QuickJSWASMModule, code: ExerciseCode, trace: RunTrace): ExerciseOutcome {
  const judge = Judge.open(qjs, code);
  try {
    const meta = judge.meta();
    const built = judge.build(trace.seed);
    const result = gradeWith(meta, trace, () => judge.evaluate(trace, built));
    const current = trace.status === "completed" && trace.scenarioVersion === meta.version;
    return { built, trace, result, metrics: current ? judge.metrics(trace, built) : null };
  } finally {
    judge.dispose();
  }
}
