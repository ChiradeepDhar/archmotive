import {
  TraceView,
  buildScenario,
  describeRecord,
  type CheckEval,
  type CheckEvidence,
  type ConceptId,
  type ScenarioDef,
  type ScenarioMeta,
} from "./scenario";
import type { BuiltScenario, RunStatus, RunTrace } from "./types";

export interface CheckOutcome {
  id: string;
  title: string;
  rule: string;
  concepts: ConceptId[];
  status: "passed" | "failed" | "not_evaluated";
  summary: string;
  evidence: CheckEvidence[];
  explanation: { why: string; investigate: string[] };
}

export interface RuntimeIssue {
  seq: number;
  stepId: string;
  label: string;
  detail: string;
  /** Event handlers may throw on purpose to request redelivery. */
  requestedRetry: boolean;
}

export interface GradeResult {
  scenarioId: string;
  scenarioVersion: number;
  seed: number;
  runnerVersion: string;
  runStatus: RunStatus;
  verdict: "passed" | "failed" | "error";
  headline: string;
  checks: CheckOutcome[];
  passed: number;
  total: number;
  runtimeIssues: RuntimeIssue[];
}

const RUN_STATUS_HEADLINE: Record<Exclude<RunStatus, "completed">, string> = {
  compile_error: "The code did not compile. No scenario steps ran.",
  load_error: "A module threw while loading. No scenario steps ran.",
  contract_error: "The project does not match the service contract. No scenario steps ran.",
  limit_exceeded: "The run was stopped by a resource limit before the scenario finished.",
  runner_error: "The simulator itself failed. This is not a problem with your implementation.",
};

/** Evaluates a scenario's checks against raw observations. Pure: same trace, same grade. */
export function grade(def: ScenarioDef, trace: RunTrace, built?: BuiltScenario): GradeResult {
  return gradeWith(def, trace, () => {
    const view = new TraceView(trace, built ?? buildScenario(def, trace.seed));
    return def.checks.map((c) => {
      try {
        return c.evaluate(view);
      } catch (e) {
        return { passed: false, summary: checkFailure(e) };
      }
    });
  });
}

export const CHECK_FAILURE_PREFIX = "The check could not interpret the responses: ";
const checkFailure = (e: unknown) => CHECK_FAILURE_PREFIX + (e instanceof Error ? e.message : String(e));

/**
 * Assembles a grade from check results computed elsewhere (in the judge sandbox, or by `grade`).
 * `evaluate` runs only when the scenario completed under the current version.
 */
export function gradeWith(def: ScenarioMeta, trace: RunTrace, evaluate: () => CheckEval[]): GradeResult {
  const base = {
    scenarioId: def.id,
    scenarioVersion: trace.scenarioVersion,
    seed: trace.seed,
    runnerVersion: trace.runnerVersion,
    runStatus: trace.status,
    total: def.checks.length,
  };
  const runtimeIssues: RuntimeIssue[] = trace.steps
    .filter((r) => r.status === "threw" || r.status === "invalid")
    .map((r) => ({
      seq: r.seq,
      stepId: r.stepId,
      label: r.label,
      detail: describeRecord(r),
      requestedRetry: r.kind === "deliver" && r.status === "threw",
    }));

  if (trace.status !== "completed" || trace.scenarioVersion !== def.version) {
    const headline =
      trace.status === "completed"
        ? `This run used scenario version ${trace.scenarioVersion}; the current version is ${def.version}. Re-run to compare.`
        : RUN_STATUS_HEADLINE[trace.status];
    return {
      ...base,
      verdict: "error",
      headline,
      passed: 0,
      runtimeIssues,
      checks: def.checks.map((c) => ({
        id: c.id,
        title: c.title,
        rule: c.rule,
        concepts: c.concepts,
        status: "not_evaluated",
        summary: "Not evaluated because the scenario did not complete.",
        evidence: [],
        explanation: c.explanation,
      })),
    };
  }

  const results = evaluate();
  const checks: CheckOutcome[] = def.checks.map((c, i) => {
    const res = results[i] ?? { passed: false, summary: "The judge returned no result for this check." };
    return {
      id: c.id,
      title: c.title,
      rule: c.rule,
      concepts: c.concepts,
      status: res.passed ? "passed" : "failed",
      summary: res.summary,
      evidence: res.evidence ?? [],
      explanation: c.explanation,
    };
  });
  const passed = checks.filter((c) => c.status === "passed").length;
  const verdict = passed === checks.length ? "passed" : "failed";
  return {
    ...base,
    verdict,
    headline:
      verdict === "passed"
        ? `All ${checks.length} checks passed in this scenario.`
        : `${checks.length - passed} of ${checks.length} checks failed.`,
    checks,
    passed,
    runtimeIssues,
  };
}
