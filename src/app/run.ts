import { WorkerRunner } from "@/engine/client";
import type { ExerciseOutcome } from "@/engine/exercise";
import type { ProjectFiles, RunTrace } from "@/engine/types";
import type { Mission } from "@/content";

let runner: WorkerRunner | null = null;
const getRunner = () => (runner ??= new WorkerRunner());

export type RunOutcome = ExerciseOutcome;

/** Runs a mission for each seed in the Worker: the judge builds and grades; the learner's code runs in its own sandbox. */
export const runMission = (mission: Mission, files: ProjectFiles, seeds: number[]): Promise<RunOutcome[]> =>
  getRunner().runExercise(files, mission.code, seeds);

/** Re-grades a saved run of this mission, for example when it is opened from history. */
export const regradeRun = (mission: Mission, trace: RunTrace): Promise<RunOutcome> => getRunner().regrade(mission.code, trace);
