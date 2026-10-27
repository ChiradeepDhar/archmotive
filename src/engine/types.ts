// Shared types for the simulator, the runner and the grader.
// Everything that crosses the Worker boundary is plain JSON.

export type ProjectFiles = Record<string, string>;

export type HandlerName =
  | "reserve"
  | "cancel"
  | "getReservation"
  | "getAvailability"
  | "handlePaymentEvent"
  | "getSlotSummary";

export type Capability =
  | "db.get"
  | "db.put"
  | "db.delete"
  | "db.list"
  | "email.send"
  | "ledger.post"
  | "payments.refund"
  | "cache.get"
  | "cache.set"
  | "cache.delete";

export type DbState = Record<string, Record<string, unknown>>;

/** Makes a simulated dependency fail. Scoped to a step (and optionally one delivery attempt). */
export interface FaultRule {
  capability: Capability;
  stepId: string;
  attempt?: number;
  /** Fail only the nth matching call inside that step attempt (1-based). Omit to fail every call. */
  call?: number;
  code: string;
  message: string;
}

export interface CallStep {
  id: string;
  kind: "call";
  handler: HandlerName;
  input: unknown;
  label: string;
  actor?: string;
  probe?: boolean;
}

export interface DeliverStep {
  id: string;
  kind: "deliver";
  handler: "handlePaymentEvent";
  event: Record<string, unknown>;
  label: string;
  /** Provider redelivers after this many steps when the handler throws or nacks. */
  retryAfter?: number;
  maxAttempts?: number;
}

export interface AdvanceStep {
  id: string;
  kind: "advance";
  ms: number;
  label: string;
}

export type Step = CallStep | DeliverStep | AdvanceStep;

/** A scenario after fixture generation: everything the runner needs, nothing it should not see. */
export interface BuiltScenario {
  scenarioId: string;
  scenarioVersion: number;
  seed: number;
  startTime: number;
  seedState: DbState;
  steps: Step[];
  faults: FaultRule[];
  requiredHandlers: HandlerName[];
  /** Simulated milliseconds added after every executed step. */
  tickMs: number;
}

export interface SimError {
  name: string;
  message: string;
  code?: string;
  stack?: string;
}

export type EffectKind = "email" | "ledger" | "refund";

export interface Effect {
  seq: number;
  stepId: string;
  attempt: number;
  kind: EffectKind;
  data: Record<string, unknown>;
  status: "delivered" | "deduped" | "failed";
  failure?: { code: string; message: string };
}

export interface DbChange {
  table: string;
  id: string;
  before: unknown;
  after: unknown;
  rolledBack?: boolean;
}

export interface CacheOp {
  op: "get" | "set" | "delete";
  key: string;
  hit?: boolean;
  ttlMs?: number | null;
}

export interface LogLine {
  level: "info" | "warn" | "error";
  text: string;
}

export interface StepRecord {
  seq: number;
  stepId: string;
  attempt: number;
  kind: Step["kind"];
  handler?: HandlerName;
  label: string;
  actor?: string;
  probe?: boolean;
  input?: unknown;
  at: number;
  status: "ok" | "threw" | "nack" | "invalid" | "advanced" | "limit";
  value?: unknown;
  error?: SimError;
  /** Why a result was rejected by the contract (status "invalid"). */
  contractNote?: string;
  effects: Effect[];
  dbChanges: DbChange[];
  cacheOps: CacheOp[];
  logs: LogLine[];
  ops: { dbReads: number; dbWrites: number; cacheHits: number; cacheMisses: number };
  redelivery?: "scheduled" | "exhausted";
  faultsInjected: string[];
}

export type RunStatus =
  | "completed"
  | "compile_error"
  | "load_error"
  | "contract_error"
  | "limit_exceeded"
  | "runner_error";

export interface CompileDiagnostic {
  file: string;
  message: string;
  line?: number;
  column?: number;
}

export interface RunTrace {
  runnerVersion: string;
  scenarioId: string;
  scenarioVersion: number;
  seed: number;
  status: RunStatus;
  diagnostics: CompileDiagnostic[];
  contractErrors: string[];
  loadError?: SimError & { file?: string };
  limit?: { kind: "time" | "memory" | "output" | "events" | "storage"; message: string; stepId?: string };
  runnerError?: string;
  steps: StepRecord[];
  effects: Effect[];
  finalState: DbState;
  logsTruncated: boolean;
  wallMs: number;
}

export interface RunLimits {
  totalMs: number;
  perStepMs: number;
  memoryBytes: number;
  stackBytes: number;
  maxLogLines: number;
  maxLogChars: number;
  maxValueBytes: number;
  maxRecords: number;
  maxRecordBytes: number;
  maxSteps: number;
  maxEffects: number;
}

export const DEFAULT_LIMITS: RunLimits = {
  totalMs: 3000,
  perStepMs: 500,
  memoryBytes: 32 * 1024 * 1024,
  stackBytes: 256 * 1024,
  maxLogLines: 300,
  maxLogChars: 500,
  maxValueBytes: 16 * 1024,
  maxRecords: 2000,
  maxRecordBytes: 8 * 1024,
  maxSteps: 400,
  maxEffects: 400,
};
