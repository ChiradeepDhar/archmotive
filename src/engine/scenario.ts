import type { BuiltScenario, Effect, EffectKind, HandlerName, RunTrace, Step, StepRecord } from "./types";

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

/** Read-only queries over a finished trace, used by checks. */
export class TraceView {
  private steps: Map<string, Step>;
  constructor(
    readonly trace: RunTrace,
    readonly built: BuiltScenario,
  ) {
    this.steps = new Map(built.steps.map((s) => [s.id, s]));
  }

  step(id: string): Step | undefined {
    return this.steps.get(id);
  }

  attempts(stepId: string): StepRecord[] {
    return this.trace.steps.filter((r) => r.stepId === stepId);
  }

  final(stepId: string): StepRecord | undefined {
    const a = this.attempts(stepId);
    return a[a.length - 1];
  }

  /** The handler's last return value for a step, when it returned normally. */
  value<T = Record<string, unknown>>(stepId: string): T | undefined {
    const r = this.final(stepId);
    return r && (r.status === "ok" || r.status === "nack") ? (r.value as T) : undefined;
  }

  ok(stepId: string): boolean {
    return (this.value<{ ok?: unknown }>(stepId) ?? {}).ok === true;
  }

  errorCode(stepId: string): string | undefined {
    const v = this.value<{ ok?: unknown; error?: unknown }>(stepId);
    return v && v.ok === false && typeof v.error === "string" ? v.error : undefined;
  }

  records(handler?: HandlerName): StepRecord[] {
    return this.trace.steps.filter((r) => r.kind !== "advance" && (!handler || r.handler === handler));
  }

  delivered(kind: EffectKind, pred: (e: Effect) => boolean = () => true): Effect[] {
    return this.trace.effects.filter((e) => e.kind === kind && e.status === "delivered" && pred(e));
  }

  seqsOf(stepId: string): number[] {
    return this.attempts(stepId).map((r) => r.seq);
  }

  /** Short human description of what a step attempt returned. */
  describe(stepId: string): string {
    const r = this.final(stepId);
    if (!r) return "did not run";
    return describeRecord(r);
  }
}

export function describeRecord(r: StepRecord): string {
  switch (r.status) {
    case "ok":
    case "nack":
      return `returned ${compact(r.value)}`;
    case "threw":
      return `threw ${r.error?.name ?? "Error"}: ${r.error?.message ?? ""}`;
    case "invalid":
      return `returned an invalid response (${r.contractNote ?? "contract violation"})`;
    case "limit":
      return "was stopped by a resource limit";
    default:
      return r.status;
  }
}

export function compact(v: unknown, max = 140): string {
  let s: string;
  try {
    s = JSON.stringify(v);
  } catch {
    s = String(v);
  }
  if (s === undefined) s = "undefined";
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
