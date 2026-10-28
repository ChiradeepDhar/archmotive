// Shared types for repository labs: the runtime, the grader and the workspace.
// Everything that crosses the Worker boundary is plain JSON.

export type LabFiles = Record<string, string>;

/** The lab runtime version content is written against. Newer content asks the learner to reload. */
export const LAB_RUNTIME_VERSION = 1;

export interface LabRequest {
  method: string;
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
  /** Which service handles it (package.json `lab.services`). Default "api". */
  service?: string;
}

export interface LabResponse {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

export interface LabError {
  name: string;
  message: string;
  code?: string;
  stack?: string;
}

export interface LabLog {
  at: number;
  level: "info" | "warn" | "error";
  text: string;
}

export interface LabEmail {
  id: string;
  at: number;
  to: string;
  template: string;
  subject?: string;
  data?: unknown;
  key?: string;
}

export interface LabDbChange {
  at: number;
  table: string;
  id: string;
  before: unknown;
  after: unknown;
}

/** The repository's own description of how to run it: package.json `lab`. */
export interface LabManifest {
  /** Service name → entry file, e.g. { "api": "src/main.ts" }. */
  services: Record<string, string>;
  /** Where the payment provider sends webhooks. */
  webhooks?: { payments?: { service?: string; path: string } };
  env?: Record<string, unknown>;
  /** npm scripts that the simulated terminal understands, from package.json `scripts`. */
  scripts: Record<string, string>;
}

export interface LabLimits {
  memoryBytes: number;
  stackBytes: number;
  /** Wall-clock budget for one call into the runtime (a request, a test file, a check). */
  wallMs: number;
  /** Simulated time one call may advance before it is treated as stuck. */
  simMs: number;
  maxLogLines: number;
  maxRows: number;
}

export const LAB_LIMITS: LabLimits = {
  memoryBytes: 64 * 1024 * 1024,
  stackBytes: 1024 * 1024,
  wallMs: 4000,
  simMs: 60 * 60 * 1000,
  maxLogLines: 2000,
  maxRows: 20000,
};

export interface TestCaseResult {
  file: string;
  name: string;
  status: "passed" | "failed" | "skipped" | "todo";
  error?: LabError & { line?: number; at?: string };
  simMs?: number;
}

export interface TestFileResult {
  file: string;
  status: "passed" | "failed" | "error";
  tests: TestCaseResult[];
  /** The file could not run at all: a compile error, a missing module, a stuck test. */
  error?: LabError & { line?: number; at?: string };
  logs: LabLog[];
}

export interface TestRun {
  files: TestFileResult[];
  passed: number;
  failed: number;
  skipped: number;
  wallMs: number;
}

/** Thrown by the runtime for problems in the repository's code (as opposed to the platform). */
export class LabCodeError extends Error {
  constructor(
    message: string,
    readonly detail?: LabError & { line?: number; at?: string },
  ) {
    super(message);
  }
}
