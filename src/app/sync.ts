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

export type Table = "workspaces" | "checkpoints" | "runs" | "progress" | "sync_tombstones";

export class RemoteError extends Error {
  constructor(
    message: string,
    /**
     * network: retry later · auth: session expired · rejected: the server refused this data ·
     * throttled: past the fair-use allowance (migration 0019); keep it and retry after retryAfterMs
     */
    public kind: "network" | "auth" | "rejected" | "throttled",
    public retryAfterMs = 0,
  ) {
    super(message);
  }
}

/** The only cloud operations sync needs. Every call is scoped to the signed-in user by RLS. */
export interface Remote {
  upsert(table: Table, rows: object[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }): Promise<void>;
  remove(table: Table, match: Record<string, string>): Promise<void>;
  /** Rows written after `afterSeq` in server order (migration 0015), at most `limit`, oldest first. */
  page<T>(table: Table, columns: string, afterSeq: number, limit: number): Promise<T[]>;
}

/** What a fair-use refusal with hint "retry_after=<seconds>" means for this device's saving. */
function throttled(hint?: string | null): RemoteError {
  const seconds = Number(/retry_after=(\d+)/.exec(hint ?? "")?.[1] ?? 3600);
  const message =
    seconds <= 90
      ? "Many saves in a short time, so cloud sync is paused for a minute. Your work is saved on this device and syncs shortly."
      : "Daily cloud sync limit reached. Your work is saved on this device and syncs tomorrow.";
  return new RemoteError(message, "throttled", seconds * 1000);
}

export function classify(error: { message?: string; code?: string; hint?: string | null } | null, status: number): RemoteError {
  const message = error?.message ?? `HTTP ${status}`;
  if (status === 0 || /fetch|network|timed? ?out/i.test(message)) return new RemoteError(message, "network");
  if (status === 401 || error?.code === "PGRST301" || /jwt/i.test(message)) return new RemoteError(message, "auth");
  if (error?.code === "54000") return throttled(error.hint);
  if (error?.code === "53400")
    return new RemoteError("Cloud storage for your account is full. This change is kept on this device; delete old checkpoints in Settings to free space.", "rejected");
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
    async page<T>(table: Table, columns: string, afterSeq: number, limit: number) {
      const { data, error, status } = await sb.from(table).select(columns).gt("server_seq", afterSeq).order("server_seq", { ascending: true }).limit(limit);
      if (error) throw classify(error, status);
      return (data ?? []) as T[];
    },
  };
}

// ---------------------------------------------------------------- row mapping

const iso = (ms: number) => new Date(ms).toISOString();

/** Set by the database on every write (migration 0015); never sent by this client. */
interface Stamped {
  server_seq?: number;
  server_received_at?: string;
}
export interface TombstoneRow {
  table_name: "checkpoints" | "runs";
  record_key: string;
  server_seq: number;
  deleted_at: string;
}
export interface WorkspaceRow extends Stamped {
  user_id: string;
  key: string;
  files: Record<string, string>;
  active_file: string | null;
  seed: number;
  note: string;
  updated_at: string;
}
export interface CheckpointRow extends Stamped {
  id: string;
  user_id: string;
  workspace_key: string;
  label: string;
  files: Record<string, string>;
  auto: boolean;
  mission_id: string | null;
  created_at: string;
}
export interface RunRow extends Stamped {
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
export interface ProgressRow extends Stamped {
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
    data: { chapters: p.chapters, drills: p.drills, labs: p.labs ?? {}, katas: p.katas ?? {}, practiceDays: p.practiceDays, milestones: p.milestones, xp: p.xp },
    updated_at: iso(p.updatedAt ?? Date.now()),
  }),
};

export const fromRow = {
  workspace: (r: WorkspaceRow, owner: string): WorkspaceRec => ({
    key: localWorkspaceKey(owner, r.key),
    owner,
    kind: r.key === "project" ? "project" : r.key.startsWith("academy:") ? "academy" : r.key.startsWith("lab:") ? "lab" : r.key.startsWith("kata:") ? "kata" : "drill",
    drillId: r.key.startsWith("drill:") ? r.key.slice(6) : r.key.startsWith("lab:") ? r.key.slice(4) : r.key.startsWith("kata:") ? r.key.slice(5) : undefined,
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
  /** paused: past the fair-use allowance; changes wait on this device until it resets. */
  state: "idle" | "syncing" | "synced" | "offline" | "paused" | "error";
  pending: number;
  lastSyncedAt?: number;
  message?: string;
}

const RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000];
/** Rows per request when pulling; pages continue until a short page, so nothing is ever cut off. */
export const PULL_PAGE = 100;
/**
 * A sequence number is drawn when a write starts and becomes visible when it commits, so a row can
 * appear behind one already seen. The watermark only moves past rows received this long before the
 * newest seen; later rows are read again next time (applying them twice changes nothing).
 */
const SETTLE_MS = 60_000;
const watermarkKey = (owner: string) => `sync-watermark:${owner}`;

export class SyncEngine {
  readonly owner: string;
  private status: SyncStatus = { state: "idle", pending: 0 };
  private busy: Promise<void> | null = null;
  private again = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retries = 0;
  /** While past the fair-use allowance, nothing is sent before this time (asking again changes nothing). */
  private pausedUntil = 0;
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
    } else if (err.kind === "throttled") {
      this.pausedUntil = this.now() + err.retryAfterMs;
      await this.setStatus({ state: "paused", message: err.message });
      // Up to 10% (at most 10 minutes) later, so learners paused until midnight do not all return at once.
      this.scheduleRetry(err.retryAfterMs + Math.random() * Math.min(err.retryAfterMs * 0.1, 600_000));
    } else if (err.kind === "auth") {
      await this.setStatus({ state: "error", message: "Your session expired. Sign in again to resume syncing." });
    } else {
      await this.setStatus({ state: "error", message: `The cloud rejected a change: ${err.message}` });
    }
  }

  private scheduleRetry(after?: number) {
    if (this.stopped) return;
    if (after !== undefined && this.retryTimer) clearTimeout(this.retryTimer);
    else if (this.retryTimer) return;
    // Jittered (×0.5–1.5), so devices that lost the connection together do not all retry together.
    const delay = after ?? RETRY_MS[Math.min(this.retries++, RETRY_MS.length - 1)] * (0.5 + Math.random());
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
    if (this.now() < this.pausedUntil) {
      await this.setStatus({});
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
    // Only what changed since the last pull, in server order, page by page (F08).
    const since = (await db.getContent<number>(watermarkKey(this.owner)).catch(() => undefined)) ?? 0;
    const read = async <R extends { server_seq?: number }>(table: Table, columns: string) => {
      const rows: R[] = [];
      for (let after = since; ; ) {
        const page = await this.remote.page<R>(table, columns, after, PULL_PAGE);
        rows.push(...page);
        if (page.length < PULL_PAGE) return rows;
        after = Number(page[page.length - 1].server_seq);
      }
    };
    const stamp = "server_seq,server_received_at";
    const [workspaces, checkpoints, runs, progress, tombstones] = await Promise.all([
      read<WorkspaceRow>("workspaces", `user_id,key,files,active_file,seed,note,updated_at,${stamp}`),
      read<CheckpointRow>("checkpoints", `id,user_id,workspace_key,label,files,auto,mission_id,created_at,${stamp}`),
      read<RunRow>("runs", `id,user_id,workspace_key,mission_id,scenario_id,scenario_version,seed,runner_version,verdict,run_status,passed,total,checks,created_at,${stamp}`),
      read<ProgressRow>("progress", `user_id,data,updated_at,${stamp}`),
      read<TombstoneRow>("sync_tombstones", "table_name,record_key,server_seq,deleted_at"),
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
    // Deleted elsewhere, or pruned by the server: remove this device's copy, unless it has unsent changes.
    for (const t of tombstones) {
      if (t.table_name === "checkpoints" && !isPending("checkpoint", t.record_key) && (await db.getCheckpoint(t.record_key)))
        await db.deleteCheckpoint(t.record_key, { fromSync: true });
      if (t.table_name === "runs") await db.deleteRun(t.record_key);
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
    // Advance past settled rows only (see SETTLE_MS).
    const seen = [...workspaces, ...checkpoints, ...runs, ...progress].map((r) => ({ seq: Number(r.server_seq), at: Date.parse(r.server_received_at ?? "") }))
      .concat(tombstones.map((t) => ({ seq: Number(t.server_seq), at: Date.parse(t.deleted_at) })))
      .filter((r) => Number.isFinite(r.seq) && Number.isFinite(r.at));
    if (seen.length) {
      const newest = Math.max(...seen.map((r) => r.at));
      const settled = seen.filter((r) => r.at <= newest - SETTLE_MS).map((r) => r.seq);
      if (settled.length) await db.putContent(watermarkKey(this.owner), Math.max(since, ...settled)).catch(() => {});
    }
  }
}
