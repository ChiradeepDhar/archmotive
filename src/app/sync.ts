// Local-first cloud sync for signed-in learners.
// The browser stays the source of truth for the UI. Local writes queue a durable pending
// change (store.ts); this engine uploads the queue and merges cloud data back in.
// Row-level security on the server scopes every query to the signed-in user.
import type { SupabaseClient } from "@supabase/supabase-js";
import { mergeProgress, sameProgress } from "./merge";
import { mergeLearningFiles } from "@/system-design/model";
import {
  db,
  localWorkspaceKey,
  onLocalChange,
  ownerForUser,
  remoteWorkspaceKey,
  type CheckpointRec,
  type PendingRec,
  type ProgressRec,
  type RunRec,
  type WorkspaceRec,
} from "./store";

export type Table = "workspaces" | "checkpoints" | "runs" | "progress";

export class RemoteError extends Error {
  constructor(
    message: string,
    /** network: retry later · auth: session expired · rejected: the server refused this data */
    public kind: "network" | "auth" | "rejected",
  ) {
    super(message);
  }
}

/** The only cloud operations sync needs. Every call is scoped to the signed-in user by RLS. */
export interface Remote {
  upsert(table: Table, rows: object[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }): Promise<void>;
  remove(table: Table, match: Record<string, string>): Promise<void>;
  list<T>(table: Table, columns: string, opts?: { orderBy?: string; limit?: number }): Promise<T[]>;
}

function classify(error: { message?: string; code?: string } | null, status: number): RemoteError {
  const message = error?.message ?? `HTTP ${status}`;
  if (status === 0 || /fetch|network|timed? ?out/i.test(message)) return new RemoteError(message, "network");
  if (status === 401 || error?.code === "PGRST301" || /jwt/i.test(message)) return new RemoteError(message, "auth");
  return new RemoteError(message, "rejected");
}

export function supabaseRemote(sb: SupabaseClient): Remote {
  return {
    async upsert(table, rows, opts) {
      const { error, status } = await sb.from(table).upsert(rows, opts);
      if (error) throw classify(error, status);
    },
    async remove(table, match) {
      const { error, status } = await sb.from(table).delete().match(match);
      if (error) throw classify(error, status);
    },
    async list<T>(table: Table, columns: string, opts?: { orderBy?: string; limit?: number }) {
      let q = sb.from(table).select(columns);
      if (opts?.orderBy) q = q.order(opts.orderBy, { ascending: false });
      if (opts?.limit) q = q.limit(opts.limit);
      const { data, error, status } = await q;
      if (error) throw classify(error, status);
      return (data ?? []) as T[];
    },
  };
}

// ---------------------------------------------------------------- row mapping

const iso = (ms: number) => new Date(ms).toISOString();

export interface WorkspaceRow {
  user_id: string;
  key: string;
  files: Record<string, string>;
  active_file: string | null;
  seed: number;
  note: string;
  updated_at: string;
}
export interface CheckpointRow {
  id: string;
  user_id: string;
  workspace_key: string;
  label: string;
  files: Record<string, string>;
  auto: boolean;
  mission_id: string | null;
  created_at: string;
}
export interface RunRow {
  id: string;
  user_id: string;
  workspace_key: string;
  mission_id: string;
  scenario_id: string;
  scenario_version: number;
  seed: number;
  runner_version: string;
  verdict: RunRec["verdict"];
  run_status: RunRec["runStatus"];
  passed: number;
  total: number;
  checks: RunRec["checks"];
  created_at: string;
}
export interface ProgressRow {
  user_id: string;
  data: Omit<ProgressRec, "owner" | "updatedAt">;
  updated_at: string;
}

export const toRow = {
  workspace: (w: WorkspaceRec, userId: string): WorkspaceRow => ({
    user_id: userId,
    key: remoteWorkspaceKey(w.key),
    files: w.files,
    active_file: w.activeFile ?? null,
    seed: w.seed,
    note: w.note ?? "",
    updated_at: iso(w.updatedAt),
  }),
  checkpoint: (c: CheckpointRec, userId: string): CheckpointRow => ({
    id: c.id,
    user_id: userId,
    workspace_key: remoteWorkspaceKey(c.workspaceKey),
    label: c.label.slice(0, 160),
    files: c.files,
    auto: c.auto,
    mission_id: c.missionId ?? null,
    created_at: iso(c.createdAt),
  }),
  run: (r: RunRec, userId: string): RunRow => ({
    id: r.id,
    user_id: userId,
    workspace_key: remoteWorkspaceKey(r.workspaceKey),
    mission_id: r.missionId,
    scenario_id: r.scenarioId,
    scenario_version: r.scenarioVersion,
    seed: r.seed,
    runner_version: r.runnerVersion,
    verdict: r.verdict,
    run_status: r.runStatus,
    passed: r.passed,
    total: r.total,
    checks: r.checks,
    created_at: iso(r.createdAt),
  }),
  progress: (p: ProgressRec, userId: string): ProgressRow => ({
    user_id: userId,
    data: { chapters: p.chapters, drills: p.drills, labs: p.labs ?? {}, practiceDays: p.practiceDays, milestones: p.milestones, xp: p.xp },
    updated_at: iso(p.updatedAt ?? Date.now()),
  }),
};

export const fromRow = {
  workspace: (r: WorkspaceRow, owner: string): WorkspaceRec => ({
    key: localWorkspaceKey(owner, r.key),
    owner,
    kind: r.key === "project" ? "project" : r.key.startsWith("academy:") ? "academy" : r.key.startsWith("lab:") ? "lab" : "drill",
    drillId: r.key.startsWith("drill:") ? r.key.slice(6) : r.key.startsWith("lab:") ? r.key.slice(4) : undefined,
    files: r.files,
    activeFile: r.active_file ?? undefined,
    seed: r.seed,
    note: r.note,
    updatedAt: Date.parse(r.updated_at),
  }),
  checkpoint: (r: CheckpointRow, owner: string): CheckpointRec => ({
    id: r.id,
    owner,
    workspaceKey: localWorkspaceKey(owner, r.workspace_key),
    label: r.label,
    files: r.files,
    auto: r.auto,
    missionId: r.mission_id ?? undefined,
    createdAt: Date.parse(r.created_at),
  }),
  run: (r: RunRow, owner: string): RunRec => ({
    id: r.id,
    owner,
    workspaceKey: localWorkspaceKey(owner, r.workspace_key),
    missionId: r.mission_id,
    scenarioId: r.scenario_id,
    scenarioVersion: r.scenario_version,
    seed: r.seed,
    runnerVersion: r.runner_version,
    verdict: r.verdict,
    runStatus: r.run_status,
    passed: r.passed,
    total: r.total,
    checks: r.checks,
    createdAt: Date.parse(r.created_at),
  }),
  progress: (r: ProgressRow, owner: string): ProgressRec => ({ owner, ...r.data, updatedAt: Date.parse(r.updated_at) }),
};

// ---------------------------------------------------------------- engine

export interface SyncStatus {
  state: "idle" | "syncing" | "synced" | "offline" | "error";
  pending: number;
  lastSyncedAt?: number;
  message?: string;
}

const RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

export class SyncEngine {
  readonly owner: string;
  private status: SyncStatus = { state: "idle", pending: 0 };
  private busy: Promise<void> | null = null;
  private again = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retries = 0;
  private stopped = false;
  private unsubscribe: (() => void) | null = null;
  private lastPullAt = 0;

  constructor(
    private remote: Remote,
    private userId: string,
    private onStatus: (s: SyncStatus) => void = () => {},
    private now: () => number = Date.now,
  ) {
    this.owner = ownerForUser(userId);
  }

  /** Pull, then push, then keep pushing as local changes arrive. */
  async start() {
    this.unsubscribe = onLocalChange((c) => {
      if (c.owner === this.owner) void this.push();
    });
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onOnline);
      document.addEventListener("visibilitychange", this.onVisible);
    }
    await this.syncNow();
  }

  stop() {
    this.stopped = true;
    this.unsubscribe?.();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.onOnline);
      document.removeEventListener("visibilitychange", this.onVisible);
    }
  }

  private onOnline = () => void this.push();
  private onVisible = () => {
    if (document.visibilityState === "visible" && this.now() - this.lastPullAt > 30_000) void this.syncNow();
  };

  async syncNow() {
    try {
      await this.pull();
    } catch (e) {
      await this.fail(e);
      return;
    }
    await this.push();
  }

  /** Uploads everything queued. Returns how many changes are still waiting. */
  async flush(): Promise<number> {
    await this.push();
    return (await db.pending(this.owner)).length;
  }

  private async setStatus(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch, pending: (await db.pending(this.owner)).length };
    this.onStatus(this.status);
  }

  private async fail(e: unknown) {
    const err = e instanceof RemoteError ? e : new RemoteError(String(e), "network");
    if (err.kind === "network") {
      await this.setStatus({ state: "offline", message: "Offline. Changes are saved on this device and will sync when you reconnect." });
      this.scheduleRetry();
    } else if (err.kind === "auth") {
      await this.setStatus({ state: "error", message: "Your session expired. Sign in again to resume syncing." });
    } else {
      await this.setStatus({ state: "error", message: `The cloud rejected a change: ${err.message}` });
    }
  }

  private scheduleRetry() {
    if (this.stopped || this.retryTimer) return;
    // Jittered (×0.5–1.5), so devices that lost the connection together do not all retry together.
    const delay = RETRY_MS[Math.min(this.retries++, RETRY_MS.length - 1)] * (0.5 + Math.random());
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.push();
    }, delay);
  }

  push(): Promise<void> {
    if (this.busy) {
      this.again = true;
      return this.busy;
    }
    this.busy = (async () => {
      do {
        this.again = false;
        await this.pushOnce();
      } while (this.again && !this.stopped);
    })().finally(() => {
      this.busy = null;
    });
    return this.busy;
  }

  private async pushOnce() {
    if (this.stopped) return;
    const queue = await db.pending(this.owner);
    if (!queue.length) {
      await this.setStatus({ state: "synced", lastSyncedAt: this.now(), message: undefined });
      return;
    }
    await this.setStatus({ state: "syncing" });
    for (const p of queue) {
      try {
        await this.upload(p);
        await db.removePending(p);
      } catch (e) {
        if (e instanceof RemoteError && e.kind === "rejected") {
          // Invalid data will never be accepted; keep it on this device, stop retrying, and say so.
          await db.removePending(p);
          await this.fail(e);
          continue;
        }
        await this.fail(e);
        return;
      }
    }
    this.retries = 0;
    await this.setStatus({ state: "synced", lastSyncedAt: this.now(), message: undefined });
  }

  private async upload(p: PendingRec) {
    const uid = this.userId;
    switch (p.kind) {
      case "workspace": {
        const w = await db.getWorkspace(p.key);
        if (w) await this.remote.upsert("workspaces", [toRow.workspace(w, uid)], { onConflict: "user_id,key" });
        return;
      }
      case "checkpoint": {
        if (p.op === "delete") return this.remote.remove("checkpoints", { id: p.key });
        const c = await db.getCheckpoint(p.key);
        if (c) await this.remote.upsert("checkpoints", [toRow.checkpoint(c, uid)], { onConflict: "id", ignoreDuplicates: true });
        return;
      }
      case "run": {
        const r = await db.getRun(p.key);
        if (r) await this.remote.upsert("runs", [toRow.run(r, uid)], { onConflict: "id", ignoreDuplicates: true });
        return;
      }
      case "progress": {
        const pr = await db.getProgress(this.owner);
        await this.remote.upsert("progress", [toRow.progress(pr, uid)], { onConflict: "user_id" });
        return;
      }
    }
  }

  /** Merges the cloud copy into this device. Never discards local work. */
  async pull() {
    if (this.stopped) return;
    await this.setStatus({ state: "syncing" });
    const [workspaces, checkpoints, runs, progress] = await Promise.all([
      this.remote.list<WorkspaceRow>("workspaces", "user_id,key,files,active_file,seed,note,updated_at"),
      this.remote.list<CheckpointRow>("checkpoints", "id,user_id,workspace_key,label,files,auto,mission_id,created_at", { orderBy: "created_at", limit: 200 }),
      this.remote.list<RunRow>(
        "runs",
        "id,user_id,workspace_key,mission_id,scenario_id,scenario_version,seed,runner_version,verdict,run_status,passed,total,checks,created_at",
        { orderBy: "created_at", limit: 200 },
      ),
      this.remote.list<ProgressRow>("progress", "user_id,data,updated_at"),
    ]);
    this.lastPullAt = this.now();
    const pendingIds = new Set((await db.pending(this.owner)).map((p) => p.id));
    const isPending = (kind: string, key: string) => pendingIds.has(`${this.owner}|${kind}|${key}`);

    for (const row of workspaces) {
      const remote = fromRow.workspace(row, this.owner);
      const local = await db.getWorkspace(remote.key);
      if (local?.kind === "academy" && remote.kind === "academy") {
        const files = mergeLearningFiles(local.files, remote.files);
        const matchesRemote = JSON.stringify(files) === JSON.stringify(remote.files);
        if (JSON.stringify(files) !== JSON.stringify(local.files) || !matchesRemote) {
          await db.putWorkspace({ ...local, files, updatedAt: matchesRemote ? remote.updatedAt : Math.max(this.now(), local.updatedAt + 1, remote.updatedAt + 1) }, { fromSync: matchesRemote });
        }
        continue;
      }
      if (!local) {
        await db.putWorkspace(remote, { fromSync: true });
      } else if (remote.updatedAt > local.updatedAt && JSON.stringify(remote.files) !== JSON.stringify(local.files)) {
        if (isPending("workspace", local.key)) {
          // Edited here and elsewhere: keep this device's version, preserve the other as a checkpoint.
          await db.putCheckpoint({
            id: `cp_remote${this.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
            owner: this.owner,
            workspaceKey: local.key,
            label: `Changes from another device (${new Date(remote.updatedAt).toLocaleString()})`,
            files: remote.files,
            auto: false,
            createdAt: this.now(),
          });
        } else {
          await db.putWorkspace(remote, { fromSync: true });
        }
      } else if (remote.updatedAt > local.updatedAt && !isPending("workspace", local.key)) {
        await db.putWorkspace({ ...local, note: remote.note, activeFile: remote.activeFile, seed: remote.seed, updatedAt: remote.updatedAt }, { fromSync: true });
      }
    }
    for (const row of checkpoints) {
      if (!(await db.getCheckpoint(row.id))) await db.putCheckpoint(fromRow.checkpoint(row, this.owner), { fromSync: true });
    }
    for (const row of runs) {
      if (!(await db.getRun(row.id))) await db.putRun(fromRow.run(row, this.owner), { fromSync: true, keep: 50 });
    }
    if (progress[0]) {
      const remote = fromRow.progress(progress[0], this.owner);
      const local = await db.getProgress(this.owner);
      const merged = mergeProgress(local, remote, this.owner);
      if (sameProgress(merged, remote)) {
        if (!sameProgress(merged, local)) await db.putProgress({ ...merged, updatedAt: remote.updatedAt }, { fromSync: true });
      } else {
        await db.putProgress({ ...merged, updatedAt: this.now() });
      }
    }
  }
}
