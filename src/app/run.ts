import { WorkerRunner } from "@/engine/client";
import { grade, type GradeResult } from "@/engine/grade";
import { buildScenario } from "@/engine/scenario";
import type { BuiltScenario, ProjectFiles, RunTrace } from "@/engine/types";
import type { Mission } from "@/content";

let runner: WorkerRunner | null = null;
const getRunner = () => (runner ??= new WorkerRunner());

export interface RunOutcome {
  built: BuiltScenario;
  trace: RunTrace;
  result: GradeResult;
}

/** Runs a mission's scenario for each seed in the Worker and grades the observations here. */
export async function runMission(mission: Mission, files: ProjectFiles, seeds: number[]): Promise<RunOutcome[]> {
  const builts = seeds.map((s) => buildScenario(mission.scenario, s));
  const traces = await getRunner().run(files, builts);
  return traces.map((trace, i) => ({ built: builts[i], trace, result: grade(mission.scenario, trace, builts[i]) }));
}
