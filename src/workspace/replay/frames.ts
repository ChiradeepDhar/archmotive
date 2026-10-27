// The incident replay model: a finished run turned into frames, one per executed step, each saying
// what entered the service, what it touched, what it sent and what it answered. Pure, so the
// picture always matches the trace exactly.
import { HANDLER_FILES } from "@/engine/contract";
import type { GradeResult } from "@/engine/grade";
import type { VisualMetric } from "@/engine/judge";
import { compact } from "@/engine/scenario";
import type { BuiltScenario, DbState, EffectKind, HandlerName, RunTrace, StepRecord } from "@/engine/types";

export type SourceNode = "clients" | "provider" | "clock";
export type TargetNode = "db" | "cache" | EffectKind;
export type NodeId = SourceNode | "service" | TargetNode;

/** ok: answered normally. rejected: answered with a business error. retry: asked the provider to redeliver. */
export type Outcome = "ok" | "rejected" | "error" | "retry" | "time";

export interface DbWrite {
  table: string;
  id: string;
  op: "insert" | "update" | "delete";
  before: unknown;
  after: unknown;
  rolledBack: boolean;
}

export interface ReplayFrame {
  index: number;
  seq: number;
  stepId: string;
  attempt: number;
  label: string;
  /** Simulated milliseconds since the run started. */
  at: number;
  source: SourceNode;
  actor?: string;
  handler?: HandlerName;
  file?: string;
  input?: unknown;
  outcome: Outcome;
  response: string;
  dbReads: number;
  dbWrites: DbWrite[];
  cache: { hits: number; misses: number; sets: number; deletes: number };
  effects: { kind: EffectKind; status: "delivered" | "deduped" | "failed"; label: string }[];
  /** Titles of failed checks whose evidence points at this step. */
  failing: string[];
  /** Each gauge's value after this step. */
  metrics: VisualMetric[];
  /** Effects delivered so far, by kind. */
  delivered: Record<EffectKind, number>;
}

export interface Replay {
  frames: ReplayFrame[];
  nodes: NodeId[];
  firstFailure: number | null;
}

function outcomeOf(r: StepRecord): Outcome {
  if (r.kind === "advance") return "time";
  switch (r.status) {
    case "ok":
      return r.kind === "call" && (r.value as { ok?: unknown } | null)?.ok === false ? "rejected" : "ok";
    case "nack":
      return "retry";
    case "threw":
      return r.kind === "deliver" ? "retry" : "error";
    default:
      return "error";
  }
}

function responseOf(r: StepRecord): string {
  switch (r.status) {
    case "ok":
    case "nack":
      return compact(r.value, 120);
    case "threw":
      return `threw ${r.error?.name ?? "Error"}: ${r.error?.message ?? ""}`;
    case "invalid":
      return `invalid response: ${r.contractNote ?? "contract violation"}`;
    case "limit":
      return "stopped by a resource limit";
    default:
      return "time passes";
  }
}

const isGone = (v: unknown) => v === undefined || v === null;
const effectLabel = (kind: EffectKind, data: Record<string, unknown>) =>
  kind === "email" ? `email ${String(data.template ?? "")}` : `${kind} ${String(data.amountCents ?? "")}`.trim();

export function buildReplay(trace: RunTrace, result: GradeResult | null, metrics: VisualMetric[] | null | undefined): Replay {
  const failingBySeq = new Map<number, string[]>();
  for (const c of result?.checks ?? [])
    if (c.status === "failed") for (const e of c.evidence) for (const s of e.seqs) failingBySeq.set(s, [...(failingBySeq.get(s) ?? []), c.title]);

  const gauges = [...(metrics ?? [])].sort((a, b) => a.seq - b.seq);
  const current = new Map<string, VisualMetric>();
  const delivered: Record<EffectKind, number> = { email: 0, ledger: 0, refund: 0 };
  const start = trace.steps[0]?.at ?? 0;
  const used = new Set<NodeId>(["service"]);
  let g = 0;

  const frames = trace.steps.map((r, index): ReplayFrame => {
    while (g < gauges.length && gauges[g].seq <= r.seq) current.set(gauges[g].id, gauges[g++]);
    const source: SourceNode = r.kind === "deliver" ? "provider" : r.kind === "advance" ? "clock" : "clients";
    used.add(source);
    const ops = r.ops ?? { dbReads: 0, dbWrites: 0, cacheHits: 0, cacheMisses: 0 };
    const dbWrites = r.dbChanges.map((c) => ({
      table: c.table,
      id: c.id,
      op: (isGone(c.before) ? "insert" : isGone(c.after) ? "delete" : "update") as DbWrite["op"],
      before: c.before,
      after: c.after,
      rolledBack: !!c.rolledBack,
    }));
    if (ops.dbReads || dbWrites.length) used.add("db");
    const cache = {
      hits: r.cacheOps.filter((o) => o.op === "get" && o.hit).length,
      misses: r.cacheOps.filter((o) => o.op === "get" && !o.hit).length,
      sets: r.cacheOps.filter((o) => o.op === "set").length,
      deletes: r.cacheOps.filter((o) => o.op === "delete").length,
    };
    if (r.cacheOps.length) used.add("cache");
    const effects = r.effects.map((e) => {
      used.add(e.kind);
      if (e.status === "delivered") delivered[e.kind]++;
      return { kind: e.kind, status: e.status, label: effectLabel(e.kind, e.data) };
    });
    return {
      index,
      seq: r.seq,
      stepId: r.stepId,
      attempt: r.attempt,
      label: r.label,
      at: r.at - start,
      source,
      actor: r.actor,
      handler: r.handler,
      file: r.handler ? HANDLER_FILES[r.handler] : undefined,
      input: r.input,
      outcome: outcomeOf(r),
      response: responseOf(r),
      dbReads: ops.dbReads,
      dbWrites,
      cache,
      effects,
      failing: failingBySeq.get(r.seq) ?? [],
      metrics: [...current.values()],
      delivered: { ...delivered },
    };
  });

  const order: NodeId[] = ["clients", "provider", "clock", "service", "db", "cache", "email", "ledger", "refund"];
  const first = frames.find((f) => f.failing.length || f.outcome === "error");
  return { frames, nodes: order.filter((n) => used.has(n)), firstFailure: first ? first.index : null };
}

/**
 * Pairs each step of run `a` with the matching step of run `b` (same step and attempt), so two
 * replays of one scenario stay in step even when one version retried or was redelivered more.
 */
export function alignSteps(a: RunTrace, b: RunTrace): number[] {
  const key = (r: StepRecord) => `${r.stepId}#${r.attempt}`;
  const exact = new Map(b.steps.map((r, i) => [key(r), i]));
  const first = new Map<string, number>();
  b.steps.forEach((r, i) => first.has(r.stepId) || first.set(r.stepId, i));
  let last = 0;
  return a.steps.map((r) => (last = exact.get(key(r)) ?? first.get(r.stepId) ?? last));
}

/** The simulated database as it stood after a given step (seed state plus every surviving write). */
export function stateAt(built: Pick<BuiltScenario, "seedState">, trace: RunTrace, seq: number): DbState {
  const state: DbState = structuredClone(built.seedState);
  for (const r of trace.steps) {
    if (r.seq > seq) break;
    for (const c of r.dbChanges) {
      if (c.rolledBack) continue;
      const table = (state[c.table] ??= {});
      if (isGone(c.after)) delete table[c.id];
      else table[c.id] = structuredClone(c.after);
    }
  }
  return state;
}
