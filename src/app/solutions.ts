// Solutions on request, with a points forfeit.
//
// A signed-in learner can open any exercise's solution. Opening it before solving means that
// exercise awards no points, even if it is solved afterwards. The server records the reveal
// (reveal_solution(), migration 0009) and decides whether the learner had already passed; locally
// the forfeit is a progress milestone, so it merges across devices like every other milestone.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProjectFiles } from "@/engine/types";
import type { ProgressRec } from "./store";
import { recomputeXp } from "./merge";
import { revealKey } from "./xp";

export { forfeited, revealKey } from "./xp";

export interface RevealedSolution {
  revision: number;
  /** Markdown: problem, root cause, approach, why it works, traps, trade-offs. Null until written. */
  editorial: string | null;
  reference: ProjectFiles;
  alternative: ProjectFiles;
  solvedBefore: boolean;
  revealedAt: string;
}

export class SolutionError extends Error {
  constructor(
    message: string,
    readonly reason: "signed_out" | "daily_limit" | "premium" | "missing" | "network",
  ) {
    super(message);
  }
}

/** Progress with these unsolved reveals recorded. The same object when nothing changes. */
export function withReveals(p: ProgressRec, reveals: { exerciseId: string; at: number }[]): ProgressRec {
  const missing = reveals.filter((r) => p.milestones[revealKey(r.exerciseId)] === undefined);
  if (!missing.length) return p;
  const next = { ...p, milestones: { ...p.milestones, ...Object.fromEntries(missing.map((r) => [revealKey(r.exerciseId), r.at])) } };
  return { ...next, xp: recomputeXp(next) };
}

const MESSAGES: Record<SolutionError["reason"], string> = {
  signed_out: "Sign in to view solutions.",
  daily_limit: "You've opened 30 new solutions in the last day. Solutions you've already opened stay available.",
  premium: "This solution is part of Premium.",
  missing: "No solution is published for this exercise yet.",
  network: "The solution could not be loaded. Check your connection and try again.",
};

function reasonOf(error: { code?: string; message?: string }): SolutionError["reason"] {
  if (error.code === "28000" || /not signed in/.test(error.message ?? "")) return "signed_out";
  if (error.code === "54000") return "daily_limit";
  if (error.code === "42501" && /premium/.test(error.message ?? "")) return "premium";
  if (error.code === "P0002") return "missing";
  return "network";
}

const isFiles = (v: unknown): v is ProjectFiles =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((s) => typeof s === "string");

/** Records the reveal on the server (once) and returns the solution for the current revision. */
export async function revealSolution(sb: SupabaseClient, exerciseId: string): Promise<RevealedSolution> {
  let res;
  try {
    res = await sb.rpc("reveal_solution", { p_exercise_id: exerciseId });
  } catch {
    throw new SolutionError(MESSAGES.network, "network");
  }
  if (res.error) {
    const reason = reasonOf(res.error);
    throw new SolutionError(MESSAGES[reason], reason);
  }
  const d = res.data as Partial<RevealedSolution> | null;
  if (!d || !isFiles(d.reference) || !isFiles(d.alternative) || typeof d.solvedBefore !== "boolean") throw new SolutionError(MESSAGES.missing, "missing");
  return {
    revision: Number(d.revision),
    editorial: typeof d.editorial === "string" ? d.editorial : null,
    reference: d.reference,
    alternative: d.alternative,
    solvedBefore: d.solvedBefore,
    revealedAt: String(d.revealedAt),
  };
}

/** The signed-in learner's unsolved reveals, from the server, for merging into progress. */
export async function fetchUnsolvedReveals(sb: SupabaseClient): Promise<{ exerciseId: string; at: number }[]> {
  const { data, error } = await sb.from("solution_reveals").select("exercise_id, revealed_at").eq("solved_before", false).limit(1000);
  if (error || !data) return [];
  return (data as { exercise_id: string; revealed_at: string }[]).map((r) => ({ exerciseId: r.exercise_id, at: Date.parse(r.revealed_at) || Date.now() }));
}
