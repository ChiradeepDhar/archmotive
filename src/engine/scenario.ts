import type { BuiltScenario, HandlerName } from "./types";
import type { TraceView } from "./judge-runtime";

export type ConceptId =
  | "invariants"
  | "state-machines"
  | "idempotency"
  | "ordering"
  | "reconciliation"
  | "retry-safety"
  | "cache-consistency"
  | "compatibility";

export interface CheckEvidence {
  seqs: number[];
  detail: string;
}

export interface CheckEval {
  passed: boolean;
  summary: string;
  evidence?: CheckEvidence[];
}

export interface CheckDef {
  id: string;
  title: string;
  /** The rule, stated as the business requirement it enforces. */
  rule: string;
  concepts: ConceptId[];
  explanation: { why: string; investigate: string[] };
  evaluate(view: TraceView): CheckEval;
}

/** A check as data: everything but its evaluation, which runs in the judge. */
export type CheckMeta = Omit<CheckDef, "evaluate">;

/** A scenario as published data. Its build and its checks run inside the judge sandbox. */
export interface ScenarioMeta {
  id: string;
  version: number;
  title: string;
  requiredHandlers: HandlerName[];
  checks: CheckMeta[];
  covers: string[];
  limitations: string[];
}

export type ScenarioBuild = Pick<BuiltScenario, "startTime" | "seedState" | "steps" | "faults" | "tickMs">;

export interface ScenarioDef {
  id: string;
  /** Bump when fixtures or checks change meaning. Saved results keep the version they ran against. */
  version: number;
  title: string;
  requiredHandlers: HandlerName[];
  build(seed: number): ScenarioBuild;
  checks: CheckDef[];
  /** What the scenario exercises, shown as test coverage. */
  covers: string[];
  limitations: string[];
}

export function buildScenario(def: ScenarioDef, seed: number): BuiltScenario {
  const b = def.build(seed);
  return {
    scenarioId: def.id,
    scenarioVersion: def.version,
    seed,
    requiredHandlers: def.requiredHandlers,
    ...b,
  };
}

export { TraceView, compact, describeRecord } from "./judge-runtime";
