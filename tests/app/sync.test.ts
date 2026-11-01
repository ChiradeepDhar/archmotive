// Local persistence and sync, against a real IndexedDB implementation and a fake cloud.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __setStorageForTests, db, emptyProgress, type ProgressRec, type RunRec, type WorkspaceRec } from "@/app/store";
import { RemoteError, SyncEngine, classify, type Remote, type SyncStatus, type Table } from "@/app/sync";

const UID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER = `u:${UID}`;
const T = Date.UTC(2026, 9, 27, 10);

/**
 * An in-memory stand-in for Supabase, already scoped to one user as RLS would be. Like the database
 * (migration 0015) it stamps every write with a server sequence number and receipt time, and a
 * deleted checkpoint or run leaves a tombstone.
 */
class FakeRemote implements Remote {
  tables: Record<Table, Record<string, unknown>[]> = { workspaces: [], checkpoints: [], runs: [], progress: [], sync_tombstones: [] };
  fail: RemoteError | null = null;
  calls: string[] = [];
  seq = 0;
  /** Server clock for receipt times; tests move it to make rows "settled". */
  clock = Date.UTC(2026, 9, 27, 10);
  private key(table: Table, row: Record<string, unknown>) {
    return table === "workspaces" ? `${row.key}` : table === "progress" ? `${row.user_id}` : `${row.id}`;
  }
  private stamp(row: Record<string, unknown>) {
    return { ...row, server_seq: ++this.seq, server_received_at: new Date(this.clock).toISOString() };
  }
  async upsert(table: Table, rows: object[], opts?: { ignoreDuplicates?: boolean }) {
    this.calls.push(`upsert ${table}`);
    if (this.fail) throw this.fail;
    for (const r of rows as Record<string, unknown>[]) {
      if (this.tables.sync_tombstones.some((t) => t.table_name === table && t.record_key === r.id)) continue; // no resurrection
      const i = this.tables[table].findIndex((x) => this.key(table, x) === this.key(table, r));
      if (i < 0) this.tables[table].push(this.stamp(structuredClone(r)));
      else if (!opts?.ignoreDuplicates) this.tables[table][i] = this.stamp(structuredClone(r));
    }
  }
  async remove(table: Table, match: Record<string, string>) {
    if (this.fail) throw this.fail;
    const gone = this.tables[table].filter((r) => Object.entries(match).every(([k, v]) => r[k] === v));
    this.tables[table] = this.tables[table].filter((r) => !gone.includes(r));
    for (const r of gone) this.tombstone(table, String(r.id));
  }
  /** What the server's pruning or another device's delete leaves behind. */
  tombstone(table: Table, id: string) {
    this.tables[table] = this.tables[table].filter((r) => r.id !== id);
    this.tables.sync_tombstones.push({ table_name: table, record_key: id, server_seq: ++this.seq, deleted_at: new Date(this.clock).toISOString() });
  }
  /** A row written straight into the cloud, as another device would. */
  put(table: Table, row: Record<string, unknown>) {
    this.tables[table].push(this.stamp(structuredClone(row)));
  }
  pages: string[] = [];
  async page<T>(table: Table, _columns: string, afterSeq: number, limit: number) {
    this.pages.push(`${table}>${afterSeq}`);
    if (this.fail) throw this.fail;
    // Rows put in by older tests without a stamp get one now.
    this.tables[table] = this.tables[table].map((r) => (r.server_seq === undefined ? this.stamp(r) : r));
    return structuredClone(
      this.tables[table].filter((r) => Number(r.server_seq) > afterSeq).sort((a, b) => Number(a.server_seq) - Number(b.server_seq)).slice(0, limit),
    ) as T[];
  }
}

const ws = (owner: string, src: string, updatedAt = T): WorkspaceRec => ({
  key: `${owner}|project`,
  owner,
  kind: "project",
  files: { "src/reservations.js": src },
  seed: 1,
  updatedAt,
});

const run = (owner: string): RunRec => ({
  id: "run_local001",
  owner,
  workspaceKey: `${owner}|project`,
  missionId: "ch1",
  scenarioId: "booking.ch1",
  scenarioVersion: 1,
  seed: 1,
  runnerVersion: "qjs-sim-1.0",
  createdAt: T,
  verdict: "failed",
  runStatus: "completed",
  passed: 2,
  total: 6,
  checks: [{ id: "ch1.no-overbooking", status: "failed", concepts: ["invariants"], title: "No slot is overbooked" }],
  files: { "src/reservations.js": "x" },
  trace: { status: "completed" } as RunRec["trace"],
});

let engine: SyncEngine | null = null;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  __setStorageForTests(null);
});
afterEach(() => {
  engine?.stop();
  engine = null;
});

const start = (remote: Remote) => (engine = new SyncEngine(remote, UID, () => {}, () => T + 60_000));

describe("local store", () => {
  it("never queues guest writes for upload", async () => {
    await db.putWorkspace(ws("guest", "a"));
    await db.putProgress(emptyProgress("guest"));
    expect(await db.pending("guest")).toEqual([]);
  });

  it("queues signed-in writes durably, one entry per record", async () => {
    await db.putWorkspace(ws(OWNER, "a"));
    await db.putWorkspace(ws(OWNER, "b"));
    const q = await db.pending(OWNER);
    expect(q.map((p) => `${p.kind}:${p.key}`)).toEqual([`workspace:${OWNER}|project`]);
  });

  it("keeps each account's work separate on a shared device", async () => {
    const other = "u:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    await db.putWorkspace(ws(OWNER, "mine"));
    await db.putWorkspace(ws(other, "theirs"));
    await db.putRun(run(OWNER));
    const mine = await db.ownerData(OWNER);
    const theirs = await db.ownerData(other);
    expect(mine.workspaces.map((w) => w.files["src/reservations.js"])).toEqual(["mine"]);
    expect(theirs.workspaces.map((w) => w.files["src/reservations.js"])).toEqual(["theirs"]);
    expect(theirs.runs).toEqual([]);
    expect(await db.allRuns(other)).toEqual([]);
    await db.deleteOwner(OWNER);
    expect((await db.ownerData(other)).workspaces).toHaveLength(1);
    expect(await db.hasData(OWNER)).toBe(false);
  });
});

describe("push", () => {
  it("uploads queued changes, without run traces or code, and clears the queue", async () => {
    const remote = new FakeRemote();
    await db.putWorkspace(ws(OWNER, "code v1"));
    await db.putRun(run(OWNER));
    await db.putProgress({ ...emptyProgress(OWNER), xp: 10, milestones: { "fix:ch1": T } });
    expect(await start(remote).flush()).toBe(0);
    expect(remote.tables.workspaces).toEqual([
      expect.objectContaining({ user_id: UID, key: "project", files: { "src/reservations.js": "code v1" } }),
    ]);
    expect(remote.tables.runs[0]).toMatchObject({ id: "run_local001", user_id: UID, workspace_key: "project", passed: 2 });
    expect(remote.tables.runs[0]).not.toHaveProperty("trace");
    expect(remote.tables.runs[0]).not.toHaveProperty("files");
    expect(remote.tables.progress[0]).toMatchObject({ user_id: UID, data: { xp: 10 } });
  });

  it("keeps changes queued while offline and sends them when back online", async () => {
    const remote = new FakeRemote();
    remote.fail = new RemoteError("Failed to fetch", "network");
    await db.putWorkspace(ws(OWNER, "offline edit"));
    const statuses: string[] = [];
    engine = new SyncEngine(remote, UID, (s) => statuses.push(s.state));
    expect(await engine.flush()).toBe(1);
    expect(statuses).toContain("offline");
    remote.fail = null;
    expect(await engine.flush()).toBe(0);
    expect(remote.tables.workspaces).toHaveLength(1);
    expect(statuses.at(-1)).toBe("synced");
  });

  it("reports data the server rejects and stops retrying it, keeping the local copy", async () => {
    const remote = new FakeRemote();
    remote.fail = new RemoteError('violates check constraint "workspaces_files_check"', "rejected");
    await db.putWorkspace(ws(OWNER, "huge"));
    let message = "";
    engine = new SyncEngine(remote, UID, (s) => (message = s.message ?? message));
    expect(await engine.flush()).toBe(0);
    expect(message).toMatch(/rejected/);
    expect((await db.getWorkspace(`${OWNER}|project`))?.files["src/reservations.js"]).toBe("huge");
  });
});

describe("pull", () => {
  it("brings an account's work to a new device", async () => {
    const remote = new FakeRemote();
    remote.tables.workspaces.push({ user_id: UID, key: "project", files: { "src/reservations.js": "from cloud" }, active_file: null, seed: 1, note: "n", updated_at: new Date(T).toISOString() });
    remote.tables.checkpoints.push({ id: "cp_cloud001", user_id: UID, workspace_key: "project", label: "Cloud cp", files: {}, auto: false, mission_id: "ch1", created_at: new Date(T).toISOString() });
    remote.tables.runs.push({ id: "run_cloud001", user_id: UID, workspace_key: "project", mission_id: "ch1", scenario_id: "booking.ch1", scenario_version: 1, seed: 1, runner_version: "v", verdict: "passed", run_status: "completed", passed: 6, total: 6, checks: [], created_at: new Date(T).toISOString() });
    remote.tables.progress.push({ user_id: UID, data: { chapters: { 1: { status: "completed", startedAt: 1, completedAt: 2 } }, drills: {}, practiceDays: [], milestones: {}, xp: 100 }, updated_at: new Date(T).toISOString() });
    await start(remote).syncNow();
    expect((await db.getWorkspace(`${OWNER}|project`))?.files["src/reservations.js"]).toBe("from cloud");
    expect((await db.getCheckpoint("cp_cloud001"))?.workspaceKey).toBe(`${OWNER}|project`);
    const r = await db.getRun("run_cloud001");
    expect(r?.passed).toBe(6);
    expect(r?.trace).toBeUndefined();
    expect((await db.getProgress(OWNER)).chapters[1].status).toBe("completed");
    expect(await db.pending(OWNER)).toEqual([]);
  });

  it("on a conflict keeps this device's edit and saves the other device's code as a checkpoint", async () => {
    const remote = new FakeRemote();
    await db.putWorkspace(ws(OWNER, "edited here", T)); // queued, not yet uploaded
    remote.tables.workspaces.push({ user_id: UID, key: "project", files: { "src/reservations.js": "edited elsewhere" }, active_file: null, seed: 1, note: "", updated_at: new Date(T + 5_000).toISOString() });
    await start(remote).syncNow();
    expect((await db.getWorkspace(`${OWNER}|project`))?.files["src/reservations.js"]).toBe("edited here");
    const cps = await db.checkpoints(`${OWNER}|project`);
    expect(cps.find((c) => c.label.startsWith("Changes from another device"))?.files["src/reservations.js"]).toBe("edited elsewhere");
    // Both end up in the cloud: this device's code, and the checkpoint preserving the other.
    expect((remote.tables.workspaces[0].files as Record<string, string>)["src/reservations.js"]).toBe("edited here");
    expect(remote.tables.checkpoints).toHaveLength(1);
  });

  it("merges progress from two devices and uploads the union", async () => {
    const remote = new FakeRemote();
    const local: ProgressRec = { ...emptyProgress(OWNER), chapters: { 1: { status: "completed", startedAt: 1, completedAt: 2 } }, xp: 100 };
    await db.putProgress(local, { fromSync: true });
    remote.tables.progress.push({ user_id: UID, data: { chapters: { 2: { status: "completed", startedAt: 3, completedAt: 4 } }, drills: {}, practiceDays: [], milestones: {}, xp: 100 }, updated_at: new Date(T).toISOString() });
    await start(remote).syncNow();
    const merged = await db.getProgress(OWNER);
    expect(Object.keys(merged.chapters).sort()).toEqual(["1", "2"]);
    expect(merged.xp).toBe(200);
    expect((remote.tables.progress[0].data as { xp: number }).xp).toBe(200);
  });
});

describe("incremental pull (server order, pages, tombstones)", () => {
  const remoteRun = (id: string, n = 1) => ({
    id, user_id: UID, workspace_key: "project", mission_id: "ch1", scenario_id: "booking.ch1", scenario_version: 1, seed: n,
    runner_version: "qjs-sim-1.0", verdict: "failed", run_status: "completed", passed: 0, total: 3, checks: [], created_at: new Date(T).toISOString(),
  });

  it("reads every row page by page, with no cut-off at 200", async () => {
    const remote = new FakeRemote();
    // Named checkpoints are never pruned, so all 250 must arrive (the old pull stopped at 200).
    for (let i = 0; i < 250; i++)
      remote.put("checkpoints", { id: `cp_bulk${String(i).padStart(4, "0")}`, user_id: UID, workspace_key: "project", label: `Saved ${i}`, files: {}, auto: false, mission_id: null, created_at: new Date(T).toISOString() });
    await start(remote).pull();
    expect(await db.getCheckpoint("cp_bulk0000")).toBeTruthy();
    expect(await db.getCheckpoint("cp_bulk0249")).toBeTruthy();
    expect(remote.pages.filter((p) => p.startsWith("checkpoints>")).length).toBe(3); // 100 + 100 + 50
  });

  it("asks only for what changed since the last settled pull", async () => {
    const remote = new FakeRemote();
    remote.put("runs", remoteRun("run_old00001"));
    remote.clock += 120_000; // later writes make the first one settled
    remote.put("runs", remoteRun("run_new00001"));
    await start(remote).pull();
    remote.pages = [];
    await engine!.pull();
    // The settled run is not read again; the recent one is (it may still have company arriving).
    expect(remote.pages).toContain("runs>1");
  });

  it("removes this device's copy of a checkpoint deleted elsewhere, and of runs the server pruned", async () => {
    const remote = new FakeRemote();
    remote.put("checkpoints", { id: "cp_shared001", user_id: UID, workspace_key: "project", label: "Mine", files: {}, auto: false, mission_id: null, created_at: new Date(T).toISOString() });
    remote.put("runs", remoteRun("run_pruned01"));
    await start(remote).pull();
    expect(await db.getCheckpoint("cp_shared001")).toBeTruthy();
    expect(await db.getRun("run_pruned01")).toBeTruthy();
    remote.tombstone("checkpoints", "cp_shared001");
    remote.tombstone("runs", "run_pruned01");
    await engine!.pull();
    expect(await db.getCheckpoint("cp_shared001")).toBeUndefined();
    expect(await db.getRun("run_pruned01")).toBeUndefined();
  });

  it("never re-uploads a record the server deleted, even from a device that was offline", async () => {
    const remote = new FakeRemote();
    remote.tombstone("runs", "run_local001");
    await db.putRun(run(OWNER)); // made offline, before learning of the deletion
    expect(await start(remote).flush()).toBe(0);
    expect(remote.tables.runs).toEqual([]);
  });

  it("starts from the beginning again after this account's local data is deleted", async () => {
    const remote = new FakeRemote();
    remote.put("runs", remoteRun("run_keep0001"));
    remote.clock += 120_000;
    remote.put("runs", remoteRun("run_keep0002"));
    await start(remote).pull();
    await db.deleteOwner(OWNER);
    remote.pages = [];
    await engine!.pull();
    expect(remote.pages).toContain("runs>0");
    expect(await db.getRun("run_keep0001")).toBeTruthy();
  });

  it("pauses at the fair-use allowance, keeps changes queued without asking again, and resumes when it resets", async () => {
    const remote = new FakeRemote();
    let now = T;
    remote.fail = classify({ code: "54000", message: "Daily allowance for drafts reached", hint: "retry_after=3600" }, 400);
    await db.putWorkspace(ws(OWNER, "busy day"));
    let last: SyncStatus | null = null;
    engine = new SyncEngine(remote, UID, (s) => (last = s), () => now);
    expect(await engine.flush()).toBe(1);
    expect(last).toMatchObject({ state: "paused", message: expect.stringMatching(/Daily cloud sync limit reached/) });
    remote.fail = null;
    const calls = remote.calls.length;
    await db.putWorkspace(ws(OWNER, "busy day, later", T + 1));
    expect(await engine.flush()).toBe(1);
    expect(remote.calls).toHaveLength(calls);
    now = T + 3_600_000;
    expect(await engine.flush()).toBe(0);
    expect(remote.tables.workspaces[0]).toMatchObject({ files: { "src/reservations.js": "busy day, later" } });
    expect(last).toMatchObject({ state: "synced" });
  });

  it("explains a short burst pause differently from the daily allowance", () => {
    const burst = classify({ code: "54000", message: "x", hint: "retry_after=30" }, 400);
    expect([burst.kind, burst.retryAfterMs]).toEqual(["throttled", 30_000]);
    expect(burst.message).toMatch(/paused for a minute/);
  });

  it("explains a full cloud storage allowance and keeps the work on this device", async () => {
    const remote = new FakeRemote();
    remote.fail = new RemoteError("Cloud storage for your account is full. This change is kept on this device; delete old checkpoints in Settings to free space.", "rejected");
    await db.putWorkspace(ws(OWNER, "big edit"));
    let message = "";
    engine = new SyncEngine(remote, UID, (s) => (message = s.message ?? message));
    await engine.flush();
    expect(message).toMatch(/storage for your account is full/);
    expect((await db.getWorkspace(`${OWNER}|project`))?.files["src/reservations.js"]).toBe("big edit");
  });
});
