// Katas: short design exercises with one contract for every language. A kata defines a class API;
// its tests are language-neutral scenarios (construct, call, expect) replayed by a small harness in
// each runtime, so a scenario means the same thing in TypeScript, JavaScript and Python. Results
// are compared as JSON values (no undefined, integral floats equal integers, true is not 1).

export const KATA_LANGUAGES = ["typescript", "javascript", "python"] as const;
export type KataLanguage = (typeof KATA_LANGUAGES)[number];
export const KATA_FILE: Record<KataLanguage, string> = { typescript: "solution.ts", javascript: "solution.js", python: "solution.py" };
export const KATA_LANGUAGE_LABEL: Record<KataLanguage, string> = { typescript: "TypeScript", javascript: "JavaScript", python: "Python" };

/** Bumped when the harness contract changes; content declares the version it needs. */
export const KATA_RUNTIME_VERSION = 1;

export interface KataStep {
  /** Constructor arguments: the first step of every scenario. */
  new?: unknown[];
  /** A method call on the instance. */
  call?: string;
  args?: unknown[];
  /** The expected return value; omitted when only the call's effect matters. */
  expect?: unknown;
}
export interface KataScenario {
  name: string;
  steps: KataStep[];
}

export interface KataScenarioResult {
  name: string;
  status: "passed" | "failed";
  /** The failing step, 0-based. */
  step?: number;
  message?: string;
}

/** One run in one language. compile_error, timeout and platform_error are never a wrong answer. */
export interface KataRun {
  language: KataLanguage;
  status: "passed" | "failed" | "compile_error" | "timeout" | "platform_error";
  scenarios: KataScenarioResult[];
  /** What the solution printed, capped. */
  output: string;
  message?: string;
  line?: number;
  wallMs: number;
}

export interface KataLimits {
  wallMs: number;
  memoryBytes: number;
  outputChars: number;
}
export const KATA_LIMITS: KataLimits = { wallMs: 3000, memoryBytes: 32 * 1024 * 1024, outputChars: 20_000 };

/** The public part of a kata: what the browser receives. Hidden scenarios and references stay private. */
export interface KataBody {
  title: string;
  summary: string;
  /** Markdown. */
  prompt: string;
  className: string;
  api: { name: string; signature: string; description: string }[];
  starters: Record<KataLanguage, string>;
  tests: KataScenario[];
  runtime: number;
}

/** Summarises scenario results into the run's status. */
export function kataStatus(results: KataScenarioResult[]): "passed" | "failed" {
  return results.length > 0 && results.every((r) => r.status === "passed") ? "passed" : "failed";
}
