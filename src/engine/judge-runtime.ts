// The judge library: read-only queries over a finished trace, used by scenario checks.
// One source for both sides of the sandbox: the host imports it as a module, and the judge
// loads the same text (type-stripped) into QuickJS as the module "aftermerge:judge".
// Keep it free of runtime imports so it runs on its own inside the sandbox.
import type { BuiltScenario, Effect, EffectKind, HandlerName, RunTrace, Step, StepRecord } from "./types";

/** Bumped when the API content code can call changes incompatibly. Content declares the version it needs. */
export const JUDGE_API_VERSION = 1;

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
