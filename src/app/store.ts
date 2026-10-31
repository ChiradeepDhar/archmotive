// Local-first persistence. IndexedDB when available; an in-memory fallback otherwise
// (private windows, blocked storage), surfaced to the user as "not saved on this device".
// Every record carries an `owner`: "guest", or "u:<user id>" once signed in, so one
// account's work never appears in another account's session on the same device.
import { openDB, type IDBPDatabase } from "idb";
import type { CheckOutcome, GradeResult } from "@/engine/grade";
import type { ProjectFiles, RunTrace } from "@/engine/types";

export const OWNER_GUEST = "guest";
export const ownerForUser = (userId: string) => `u:${userId}`;
export const isAccountOwner = (owner: string) => owner.startsWith("u:");

export interface WorkspaceRec {
  key: string;
  owner: string;
  kind: "project" | "drill" | "lab" | "academy" | "kata";
  /** The drill's or lab's slug. */
  drillId?: string;
  /** For a lab: only the files the learner changed or added; the starting repository is content. */
  files: ProjectFiles;
  activeFile?: string;
  seed: number;
  note?: string;
  updatedAt: number;
}

export interface CheckpointRec {
  id: string;
  owner: string;
  workspaceKey: string;
  label: string;
  files: ProjectFiles;
  auto: boolean;
  missionId?: string;
  createdAt: number;
}

export interface RunRec {
  id: string;
  owner: string;
  workspaceKey: string;
  missionId: string;
  scenarioId: string;
  scenarioVersion: number;
  seed: number;
  runnerVersion: string;
  createdAt: number;
  verdict: GradeResult["verdict"];
  runStatus: GradeResult["runStatus"];
  passed: number;
  total: number;
  checks: Pick<CheckOutcome, "id" | "status" | "concepts" | "title">[];
  /** Kept on the device that ran it; summaries synced from other devices have neither. */
  files?: ProjectFiles;
  trace?: RunTrace;
}

export interface ProgressRec {
  owner: string;
  chapters: Record<number, { status: "in_progress" | "completed"; startedAt: number; completedAt?: number; anticipated?: boolean }>;
  drills: Record<string, { status: "in_progress" | "completed"; startedAt: number; completedAt?: number }>;
  /** Repository labs, by slug. Optional: progress saved before labs existed has none. */
  labs?: Record<string, { status: "in_progress" | "completed"; startedAt: number; completedAt?: number }>;
  /** Katas, by slug: completed when every visible scenario passes in one language (browser practice). */
  katas?: Record<string, { status: "in_progress" | "completed"; startedAt: number; completedAt?: number }>;
  practiceDays: string[];
  milestones: Record<string, number>;
  xp: number;
  updatedAt?: number;
}

export interface Prefs {
  theme: "dark" | "light" | "system";
  timeZone: string;
  weeklyGoal: number;
  showXp: boolean;
}

/** A local change not yet confirmed by the cloud. Stored durably, so it survives reloads and offline periods. */
export interface PendingRec {
  id: string;
  owner: string;
  kind: ChangeKind;
  key: string;
  op: "put" | "delete";
  at: number;
}

export type ChangeKind = "workspace" | "checkpoint" | "run" | "progress";
export type Change = Omit<PendingRec, "id" | "at">;

export interface OwnerData {
  workspaces: WorkspaceRec[];
  checkpoints: CheckpointRec[];
  runs: RunRec[];
  progress: ProgressRec;
}

export const emptyProgress = (owner: string): ProgressRec => ({ owner, chapters: {}, drills: {}, labs: {}, katas: {}, practiceDays: [], milestones: {}, xp: 0 });

/** "u:abc|drill:webhook-storm" -> "drill:webhook-storm" (the key the cloud stores). */
export const remoteWorkspaceKey = (localKey: string) => localKey.slice(localKey.indexOf("|") + 1);
export const localWorkspaceKey = (owner: string, remoteKey: string) => `${owner}|${remoteKey}`;

type StoreName = "workspaces" | "checkpoints" | "runs" | "progress" | "pending" | "content";
/** Learner data, kept per owner. */
const STORES: StoreName[] = ["workspaces", "checkpoints", "runs", "progress", "pending"];
/** Everything, including the public content cache (exercises and kits by revision and hash). */
const ALL_STORES: StoreName[] = [...STORES, "content"];

interface Backend {
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  put<T>(store: StoreName, value: T): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
  byWorkspace<T>(store: "checkpoints" | "runs", workspaceKey: string): Promise<T[]>;
  all<T>(store: StoreName): Promise<T[]>;
  clear(): Promise<void>;
}

const keyOf = (store: StoreName, v: Record<string, unknown>) =>
  String(store === "workspaces" || store === "content" ? v.key : store === "progress" ? v.owner : v.id);

function memoryBackend(): Backend {
  const data = Object.fromEntries(ALL_STORES.map((s) => [s, new Map<string, unknown>()])) as Record<StoreName, Map<string, unknown>>;
  return {
    async get(store, key) {
      return structuredClone(data[store].get(key)) as never;
    },
    async put(store, value) {
      data[store].set(keyOf(store, value as Record<string, unknown>), structuredClone(value));
    },
    async delete(store, key) {
      data[store].delete(key);
    },
    async byWorkspace(store, workspaceKey) {
      return [...data[store].values()].filter((v) => (v as { workspaceKey: string }).workspaceKey === workspaceKey).map((v) => structuredClone(v)) as never;
    },
    async all(store) {
      return [...data[store].values()].map((v) => structuredClone(v)) as never;
    },
    async clear() {
      Object.values(data).forEach((m) => m.clear());
    },
  };
}

function idbBackend(db: IDBPDatabase): Backend {
  return {
    get: (store, key) => db.get(store, key),
    put: async (store, value) => {
      await db.put(store, value);
    },
    delete: (store, key) => db.delete(store, key),
    byWorkspace: (store, workspaceKey) => db.getAllFromIndex(store, "workspaceKey", workspaceKey),
    all: (store) => db.getAll(store),
    clear: async () => {
      const tx = db.transaction(ALL_STORES, "readwrite");
      await Promise.all([...ALL_STORES.map((s) => tx.objectStore(s).clear()), tx.done]);
    },
  };
}

let backendPromise: Promise<{ backend: Backend; persistent: boolean }> | null = null;

export function storage() {
  return (backendPromise ??= (async () => {
    try {
      if (typeof indexedDB === "undefined") throw new Error("no indexedDB");
      const db = await openDB("aftermerge", 3, {
        upgrade(d, oldVersion) {
          if (oldVersion < 1) {
            d.createObjectStore("workspaces", { keyPath: "key" });
            d.createObjectStore("checkpoints", { keyPath: "id" }).createIndex("workspaceKey", "workspaceKey");
            d.createObjectStore("runs", { keyPath: "id" }).createIndex("workspaceKey", "workspaceKey");
            d.createObjectStore("progress", { keyPath: "owner" });
          }
          if (oldVersion < 2) d.createObjectStore("pending", { keyPath: "id" });
          if (oldVersion < 3) d.createObjectStore("content", { keyPath: "key" });
        },
      });
      return { backend: idbBackend(db), persistent: true };
    } catch {
      return { backend: memoryBackend(), persistent: false };
    }
  })());
}

/** For tests: replace the backend. */
export function __setStorageForTests(b: Promise<{ backend: Backend; persistent: boolean }> | null) {
  backendPromise = b;
}

// ---------------------------------------------------------------- change feed

type Listener = (change: Change) => void;
const listeners = new Set<Listener>();
const workspaceListeners = new Set<(owner: string) => void>();
/** Includes cloud pulls and deletion, so mounted learning views cannot retain stale account data. */
export function onWorkspaceChange(fn: (owner: string) => void): () => void {
  workspaceListeners.add(fn);
  return () => { workspaceListeners.delete(fn); };
}

/** Subscribe to local writes of signed-in users' records (guest writes never sync). */
export function onLocalChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

interface WriteOpts {
  /** The write came from the cloud: do not queue it to be sent back. */
  fromSync?: boolean;
}

async function recordChange(change: Change, opts?: WriteOpts) {
  if (opts?.fromSync || !isAccountOwner(change.owner)) return;
  const pending: PendingRec = { ...change, id: `${change.owner}|${change.kind}|${change.key}`, at: Date.now() };
  await (await b()).put("pending", pending);
  listeners.forEach((l) => l(change));
}

const b = async () => (await storage()).backend;
export const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const workspaceKey = (owner: string, kind: WorkspaceRec["kind"], id?: string) =>
  kind === "project" ? `${owner}|project` : `${owner}|${kind}:${id}`;

const byOwner = <T extends { owner: string }>(owner: string) => (xs: T[]) => xs.filter((x) => x.owner === owner);

export const db = {
  getWorkspace: async (key: string) => (await b()).get<WorkspaceRec>("workspaces", key),
  putWorkspace: async (w: WorkspaceRec, opts?: WriteOpts) => {
    await (await b()).put("workspaces", w);
    await recordChange({ owner: w.owner, kind: "workspace", key: w.key, op: "put" }, opts);
    workspaceListeners.forEach((fn) => fn(w.owner));
  },
  allWorkspaces: async (owner: string) => byOwner<WorkspaceRec>(owner)(await (await b()).all<WorkspaceRec>("workspaces")),

  getCheckpoint: async (id: string) => (await b()).get<CheckpointRec>("checkpoints", id),
  checkpoints: async (workspaceKey: string) =>
    (await (await b()).byWorkspace<CheckpointRec>("checkpoints", workspaceKey)).sort((x, y) => y.createdAt - x.createdAt),
  putCheckpoint: async (c: CheckpointRec, opts?: WriteOpts) => {
    await (await b()).put("checkpoints", c);
    await recordChange({ owner: c.owner, kind: "checkpoint", key: c.id, op: "put" }, opts);
  },
  deleteCheckpoint: async (id: string, opts?: WriteOpts) => {
    const existing = await (await b()).get<CheckpointRec>("checkpoints", id);
    await (await b()).delete("checkpoints", id);
    if (existing) await recordChange({ owner: existing.owner, kind: "checkpoint", key: id, op: "delete" }, opts);
  },

  getRun: async (id: string) => (await b()).get<RunRec>("runs", id),
  /** Removes this device's copy of a run the server pruned or deleted. Never queued for upload. */
  deleteRun: async (id: string) => (await b()).delete("runs", id),
  runs: async (workspaceKey: string) => (await (await b()).byWorkspace<RunRec>("runs", workspaceKey)).sort((x, y) => y.createdAt - x.createdAt),
  allRuns: async (owner: string) => byOwner<RunRec>(owner)(await (await b()).all<RunRec>("runs")).sort((x, y) => y.createdAt - x.createdAt),
  /** Keeps the most recent runs per workspace so local storage stays bounded. */
  putRun: async (r: RunRec, opts?: WriteOpts & { keep?: number }) => {
    const backend = await b();
    await backend.put("runs", r);
    const all = (await backend.byWorkspace<RunRec>("runs", r.workspaceKey)).sort((x, y) => y.createdAt - x.createdAt);
    for (const old of all.slice(opts?.keep ?? 25)) await backend.delete("runs", old.id);
    await recordChange({ owner: r.owner, kind: "run", key: r.id, op: "put" }, opts);
  },

  getProgress: async (owner: string) => (await (await b()).get<ProgressRec>("progress", owner)) ?? emptyProgress(owner),
  putProgress: async (p: ProgressRec, opts?: WriteOpts) => {
    await (await b()).put("progress", p);
    await recordChange({ owner: p.owner, kind: "progress", key: p.owner, op: "put" }, opts);
  },

  pending: async (owner: string) => byOwner<PendingRec>(owner)(await (await b()).all<PendingRec>("pending")).sort((x, y) => x.at - y.at),
  removePending: async (p: PendingRec) => {
    const backend = await b();
    const current = await backend.get<PendingRec>("pending", p.id);
    // A newer change to the same record arrived while this one was uploading: keep it queued.
    if (current && current.at === p.at) await backend.delete("pending", p.id);
  },

  ownerData: async (owner: string): Promise<OwnerData> => {
    const backend = await b();
    return {
      workspaces: byOwner<WorkspaceRec>(owner)(await backend.all<WorkspaceRec>("workspaces")),
      checkpoints: byOwner<CheckpointRec>(owner)(await backend.all<CheckpointRec>("checkpoints")),
      runs: byOwner<RunRec>(owner)(await backend.all<RunRec>("runs")),
      progress: await db.getProgress(owner),
    };
  },

  hasData: async (owner: string) => {
    const d = await db.ownerData(owner);
    return d.workspaces.length > 0 || d.runs.length > 0 || Object.keys(d.progress.chapters).length > 0;
  },

  /** Removes every local record of one owner, including queued changes and the course content cached for them. Never touches the cloud. */
  deleteOwner: async (owner: string) => {
    const backend = await b();
    for (const store of STORES) {
      for (const rec of await backend.all<Record<string, unknown>>(store)) {
        if (rec.owner === owner) await backend.delete(store, keyOf(store, rec));
      }
    }
    await db.deleteContentPrefix(`academy:${owner}:`);
    // Sync starts from the beginning again if this account signs in here later.
    await db.deleteContentPrefix(`sync-watermark:${owner}`);
    workspaceListeners.forEach((fn) => fn(owner));
  },

  exportAll: async (owner: string) => {
    const d = await db.ownerData(owner);
    return {
      exportedAt: new Date().toISOString(),
      format: "aftermerge-export-1",
      workspaces: d.workspaces,
      checkpoints: d.checkpoints,
      runs: d.runs.map(({ trace, ...rest }) => ({ ...rest, traceStatus: trace?.status })),
      progress: d.progress,
    };
  },
  clearAll: async () => (await b()).clear(),

  /** Public content cache. Exercise revisions and kits are immutable, so entries never go stale. */
  getContent: async <T>(key: string) => (await (await b()).get<{ key: string; value: T; at: number }>("content", key))?.value,
  putContent: async (key: string, value: unknown) => (await b()).put("content", { key, value, at: Date.now() }),
  /** Removes every cached content entry whose key starts with `prefix` (e.g. one account's course bodies). */
  deleteContentPrefix: async (prefix: string) => {
    const backend = await b();
    for (const row of await backend.all<{ key: string }>("content")) if (row.key.startsWith(prefix)) await backend.delete("content", row.key);
  },
  /** Bound one public-cache namespace without touching learner records or other catalogs. */
  pruneContent: async (prefix: string, keep: number) => {
    const backend = await b();
    const rows = (await backend.all<{key:string;at:number}>("content")).filter(row=>row.key.startsWith(prefix)).sort((a,b)=>b.at-a.at);
    for (const row of rows.slice(Math.max(1,keep))) await backend.delete("content",row.key);
  },
};

const PREFS_KEY = "am.prefs";
export function loadPrefs(): Prefs {
  const fallback: Prefs = {
    theme: "system",
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    weeklyGoal: 3,
    showXp: true,
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...fallback, ...(JSON.parse(raw) as Partial<Prefs>) } : fallback;
  } catch {
    return fallback;
  }
}
export function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    if (p.theme === "system") localStorage.removeItem("am.theme");
    else localStorage.setItem("am.theme", p.theme);
  } catch {
    // Preferences are a convenience; the app works without them.
  }
}
