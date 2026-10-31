// Pure merge rules used by guest-to-account migration and by cloud sync.
// Nothing a learner earned is lost, and nothing is counted twice.
import { XP_RULES, forfeited } from "./xp";
import { mergeLearningFiles } from "@/system-design/model";
import {
  localWorkspaceKey,
  remoteWorkspaceKey,
  type CheckpointRec,
  type OwnerData,
  type ProgressRec,
  type RunRec,
  type WorkspaceRec,
} from "./store";

type Entry = { status: "in_progress" | "completed"; startedAt: number; completedAt?: number; anticipated?: boolean };

const minDefined = (a?: number, b?: number) => (a === undefined ? b : b === undefined ? a : Math.min(a, b));

function mergeEntry(a?: Entry, b?: Entry): Entry | undefined {
  if (!a || !b) return a ?? b;
  const done = a.status === "completed" || b.status === "completed";
  return {
    status: done ? "completed" : "in_progress",
    startedAt: Math.min(a.startedAt, b.startedAt),
    ...(done ? { completedAt: minDefined(a.completedAt, b.completedAt) } : {}),
    ...(a.anticipated || b.anticipated ? { anticipated: true } : {}),
  };
}

function mergeMap<K extends string | number>(a: Record<K, Entry>, b: Record<K, Entry>): Record<K, Entry> {
  const out = {} as Record<K, Entry>;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<K>) {
    const m = mergeEntry(a[k], b[k]);
    if (m) out[k] = m;
  }
  return out;
}

const xp = (id: (typeof XP_RULES)[number]["id"]) => XP_RULES.find((r) => r.id === id)!.xp;

/**
 * XP is derived from what was earned, so merged progress never double-counts. An exercise whose
 * solution was opened before it was solved (a "reveal:<exercise id>" milestone) earns nothing.
 * Chapter n's exercise id is "ch<n>".
 */
export function recomputeXp(p: Pick<ProgressRec, "chapters" | "drills" | "labs" | "katas" | "milestones">): number {
  const counts = (id: string) => !forfeited(p, id);
  const done = (m: Record<string, Entry>, id: (k: string) => string) =>
    Object.entries(m).filter(([k, e]) => e.status === "completed" && counts(id(k))).length;
  const keys = Object.keys(p.milestones);
  return (
    done(p.chapters as Record<string, Entry>, (n) => `ch${n}`) * xp("chapter") +
    done(p.drills, (slug) => `drill:${slug}`) * xp("drill") +
    done(p.labs ?? {}, (slug) => `lab:${slug}`) * xp("lab") +
    done(p.katas ?? {}, (slug) => `kata:${slug}`) * xp("kata") +
    keys.filter((k) => k.startsWith("fix:") && counts(k.slice("fix:".length))).length * xp("fix") +
    keys.filter((k) => k.startsWith("robust:") && counts(k.slice("robust:".length))).length * xp("robust")
  );
}

export function mergeProgress(a: ProgressRec, b: ProgressRec, owner = a.owner): ProgressRec {
  const milestones: Record<string, number> = { ...b.milestones };
  for (const [k, t] of Object.entries(a.milestones)) milestones[k] = minDefined(t, milestones[k])!;
  const merged: ProgressRec = {
    owner,
    chapters: mergeMap(a.chapters, b.chapters),
    drills: mergeMap(a.drills, b.drills),
    labs: mergeMap(a.labs ?? {}, b.labs ?? {}),
    katas: mergeMap(a.katas ?? {}, b.katas ?? {}),
    practiceDays: [...new Set([...a.practiceDays, ...b.practiceDays])].sort().slice(-400),
    milestones,
    xp: 0,
    updatedAt: Math.max(a.updatedAt ?? 0, b.updatedAt ?? 0) || undefined,
  };
  merged.xp = recomputeXp(merged);
  return merged;
}

export const sameProgress = (a: ProgressRec, b: ProgressRec) =>
  JSON.stringify({ ...a, owner: "", updatedAt: 0 }) === JSON.stringify({ ...b, owner: "", updatedAt: 0 });

export interface MigrationPlan {
  workspaces: WorkspaceRec[];
  checkpoints: CheckpointRec[];
  runs: RunRec[];
  progress: ProgressRec;
  summary: string[];
}

const dateLabel = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/**
 * Moves guest work into an account without losing anything on either side.
 * - The account has worked on that mission (it has runs there): its code stays; the guest code becomes a checkpoint.
 * - The account only has an untouched copy (opened, never run): the guest code takes its place and the
 *   account's copy is kept as a checkpoint.
 */
export function planGuestMigration(guest: OwnerData, account: OwnerData, accountOwner: string, now: number): MigrationPlan {
  const summary: string[] = [];
  const existing = new Map(account.workspaces.map((w) => [remoteWorkspaceKey(w.key), w]));
  const worked = new Set(account.runs.map((r) => remoteWorkspaceKey(r.workspaceKey)));
  const rekey = (key: string) => localWorkspaceKey(accountOwner, remoteWorkspaceKey(key));

  const workspaces: WorkspaceRec[] = [];
  const checkpoints: CheckpointRec[] = [];
  for (const w of guest.workspaces) {
    const target = rekey(w.key);
    const remoteKey = remoteWorkspaceKey(w.key);
    const name = remoteKey === "project" ? "your project" : `the ${w.drillId ?? remoteKey} ${w.kind === "lab" ? "lab" : w.kind === "kata" ? "kata" : "drill"}`;
    const current = existing.get(remoteKey);
    if (w.kind === "academy") {
      workspaces.push({ ...w, owner: accountOwner, key: target, files: mergeLearningFiles(current?.files ?? {}, w.files), updatedAt: Math.max(now, (current?.updatedAt ?? 0) + 1, w.updatedAt) });
      if (!summary.includes("Moved your System Design learning and saved work into your account.")) summary.push("Moved your System Design learning and saved work into your account.");
      continue;
    }
    if (current && !worked.has(remoteKey)) {
      if (JSON.stringify(current.files) !== JSON.stringify(w.files)) {
        checkpoints.push({
          id: `cp_acct${now.toString(36)}${checkpoints.length}`,
          owner: accountOwner,
          workspaceKey: target,
          label: "Account copy before moving your earlier work",
          files: current.files,
          auto: true,
          createdAt: now,
        });
      }
      workspaces.push({ ...w, owner: accountOwner, key: target, updatedAt: Math.max(w.updatedAt, current.updatedAt + 1, now) });
      summary.push(`Moved ${name} into your account.`);
    } else if (current) {
      checkpoints.push({
        id: `cp_guest${now.toString(36)}${checkpoints.length}`,
        owner: accountOwner,
        workspaceKey: target,
        label: `Work from before signing in (${dateLabel(w.updatedAt)})`,
        files: w.files,
        auto: false,
        createdAt: now,
      });
      summary.push(`Your account already had ${name}, so the code from before you signed in was saved as a checkpoint.`);
    } else {
      workspaces.push({ ...w, owner: accountOwner, key: target, updatedAt: Math.max(w.updatedAt, now) });
      summary.push(`Moved ${name} into your account.`);
    }
  }
  for (const c of guest.checkpoints) checkpoints.push({ ...c, owner: accountOwner, workspaceKey: rekey(c.workspaceKey) });
  const runs = guest.runs.map((r) => ({ ...r, owner: accountOwner, workspaceKey: rekey(r.workspaceKey) }));
  if (guest.checkpoints.length) summary.push(`Moved ${guest.checkpoints.length} checkpoint${guest.checkpoints.length > 1 ? "s" : ""}.`);
  if (runs.length) summary.push(`Moved ${runs.length} run${runs.length > 1 ? "s" : ""} of history.`);

  const progress = { ...mergeProgress(account.progress, guest.progress, accountOwner), updatedAt: now };
  return { workspaces, checkpoints, runs, progress, summary };
}
