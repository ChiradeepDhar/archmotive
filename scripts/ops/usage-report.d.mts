// Types for usage-report.mjs, so the tests can import it.
export type Level = "ok" | "notice" | "urgent";

export interface Snapshot {
  measured_at: string;
  database_bytes: number;
  learners: number;
  largest_tables: { name: string; bytes: number }[];
  accounts: { measured: number; average_bytes: number; largest_bytes: number };
  account_budget_bytes: number | null;
  analytics: { today_events: number; today_browsers: number; month_events: number; events_cap: number; browsers_cap: number };
}

export interface Limits {
  databaseBytes: number;
  functionCallsPerMonth: number;
  githubStorageBytes: number;
}

export interface Check {
  id: string;
  label: string;
  used: string;
  limit: string;
  share: number;
  level: Level;
  action: string;
}

export interface Result {
  level: Level;
  title: string;
  checks: Check[];
  projected: number;
}

export const FREE_PLAN: Limits;
export const NOTICE: number;
export const URGENT: number;
export function limitsFrom(env: Record<string, string | undefined>): Limits;
export function assess(snapshot: Snapshot, options?: { limits?: Limits; artifactBytes?: number | null }): Result;
export function render(snapshot: Snapshot, result: Result, options?: { owner?: string | null }): string;
