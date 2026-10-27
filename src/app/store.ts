// Local-first persistence. IndexedDB when available; an in-memory fallback otherwise
// (private windows, blocked storage), surfaced to the user as "not saved on this device".
import { openDB, type IDBPDatabase } from "idb";
import type { CheckOutcome, GradeResult } from "@/engine/grade";
import type { ProjectFiles, RunTrace } from "@/engine/types";

export const OWNER_GUEST = "guest";

export interface WorkspaceRec {
  key: string;
  owner: string;
  kind: "project" | "drill";
  drillId?: string;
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
  files: ProjectFiles;
  trace: RunTrace;
}

export interface ProgressRec {
  owner: string;
  chapters: Record<number, { status: "in_progress" | "completed"; startedAt: number; completedAt?: number; anticipated?: boolean }>;
  drills: Record<string, { status: "in_progress" | "completed"; startedAt: number; completedAt?: number }>;
  practiceDays: string[];
  milestones: Record<string, number>;
  xp: number;
}

export interface Prefs {
  theme: "dark" | "light" | "system";
  timeZone: string;
  weeklyGoal: number;
  showXp: boolean;
}

export const emptyProgress = (owner: string): ProgressRec => ({ owner, chapters: {}, drills: {}, practiceDays: [], milestones: {}, xp: 0 });

type StoreName = "workspaces" | "checkpoints" | "runs" | "progress";

interface Backend {
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  put<T>(store: StoreName, value: T): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
  byWorkspace<T>(store: "checkpoints" | "runs", workspaceKey: string): Promise<T[]>;
  all<T>(store: StoreName): Promise<T[]>;
  clear(): Promise<void>;
}

function memoryBackend(): Backend {
  const data: Record<StoreName, Map<string, unknown>> = {
    workspaces: new Map(),
    checkpoints: new Map(),
    runs: new Map(),
    progress: new Map(),
  };
  const keyOf = (store: StoreName, v: Record<string, unknown>) =>
    String(store === "workspaces" ? v.key : store === "progress" ? v.owner : v.id);
  return {
    async get(store, key) {
      return data[store].get(key) as never;
    },
    async put(store, value) {
      data[store].set(keyOf(store, value as Record<string, unknown>), structuredClone(value));
    },
    async delete(store, key) {
      data[store].delete(key);
    },
    async byWorkspace(store, workspaceKey) {
      return [...data[store].values()].filter((v) => (v as { workspaceKey: string }).workspaceKey === workspaceKey) as never;
    },
    async all(store) {
      return [...data[store].values()] as never;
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
      const tx = db.transaction(["workspaces", "checkpoints", "runs", "progress"], "readwrite");
      await Promise.all([tx.objectStore("workspaces").clear(), tx.objectStore("checkpoints").clear(), tx.objectStore("runs").clear(), tx.objectStore("progress").clear(), tx.done]);
    },
  };
}

let backendPromise: Promise<{ backend: Backend; persistent: boolean }> | null = null;

export function storage() {
  return (backendPromise ??= (async () => {
    try {
      if (typeof indexedDB === "undefined") throw new Error("no indexedDB");
      const db = await openDB("aftermerge", 1, {
        upgrade(d) {
          d.createObjectStore("workspaces", { keyPath: "key" });
          d.createObjectStore("checkpoints", { keyPath: "id" }).createIndex("workspaceKey", "workspaceKey");
          d.createObjectStore("runs", { keyPath: "id" }).createIndex("workspaceKey", "workspaceKey");
          d.createObjectStore("progress", { keyPath: "owner" });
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

const b = async () => (await storage()).backend;
export const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const workspaceKey = (owner: string, kind: "project" | "drill", drillId?: string) =>
  kind === "project" ? `${owner}|project` : `${owner}|drill:${drillId}`;

export const db = {
  getWorkspace: async (key: string) => (await b()).get<WorkspaceRec>("workspaces", key),
  putWorkspace: async (w: WorkspaceRec) => (await b()).put("workspaces", w),
  allWorkspaces: async (owner: string) => (await (await b()).all<WorkspaceRec>("workspaces")).filter((w) => w.owner === owner),

  checkpoints: async (workspaceKey: string) =>
    (await (await b()).byWorkspace<CheckpointRec>("checkpoints", workspaceKey)).sort((x, y) => y.createdAt - x.createdAt),
  putCheckpoint: async (c: CheckpointRec) => (await b()).put("checkpoints", c),
  deleteCheckpoint: async (id: string) => (await b()).delete("checkpoints", id),

  runs: async (workspaceKey: string) => (await (await b()).byWorkspace<RunRec>("runs", workspaceKey)).sort((x, y) => y.createdAt - x.createdAt),
  allRuns: async (owner: string) => (await (await b()).all<RunRec>("runs")).filter((r) => r.owner === owner).sort((x, y) => y.createdAt - x.createdAt),
  /** Keeps the most recent runs per workspace so local storage stays bounded. */
  putRun: async (r: RunRec, keep = 25) => {
    const backend = await b();
    await backend.put("runs", r);
    const all = (await backend.byWorkspace<RunRec>("runs", r.workspaceKey)).sort((x, y) => y.createdAt - x.createdAt);
    for (const old of all.slice(keep)) await backend.delete("runs", old.id);
  },

  getProgress: async (owner: string) => (await (await b()).get<ProgressRec>("progress", owner)) ?? emptyProgress(owner),
  putProgress: async (p: ProgressRec) => (await b()).put("progress", p),

  exportAll: async (owner: string) => {
    const backend = await b();
    const own = <T extends { owner: string }>(xs: T[]) => xs.filter((x) => x.owner === owner);
    return {
      exportedAt: new Date().toISOString(),
      format: "aftermerge-export-1",
      workspaces: own(await backend.all<WorkspaceRec>("workspaces")),
      checkpoints: own(await backend.all<CheckpointRec>("checkpoints")),
      runs: own(await backend.all<RunRec>("runs")).map(({ trace, ...rest }) => ({ ...rest, traceStatus: trace.status })),
      progress: await db.getProgress(owner),
    };
  },
  clearAll: async () => (await b()).clear(),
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
    localStorage.setItem("am.theme", p.theme === "system" ? "" : p.theme);
    if (p.theme === "system") localStorage.removeItem("am.theme");
  } catch {
    // Preferences are a convenience; the app works without them.
  }
}
