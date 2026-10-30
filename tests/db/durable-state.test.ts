// Durable learner state (migration 0015), against real PostgreSQL: server-owned ordering that a
// client cannot forge, tombstones that stop deleted records coming back, first passes that outlive
// pruning (and keep reveal outcomes stable), and a per-account storage budget enforced in the database.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs } from "./harness";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const GONE = "44444444-4444-4444-8444-444444444444";
const KIT = "a".repeat(64);
let db: PGlite;
const as = <T>(uid: string, fn: () => Promise<T>) => runAs(db, "authenticated", uid, fn);
const run = (uid: string, id: string, verdict = "failed", mission = "ch1", createdAt = "now()") =>
  as(uid, () =>
    db.query(
      `insert into public.runs (id, workspace_key, mission_id, scenario_id, scenario_version, seed, runner_version, verdict, run_status, passed, total, checks, created_at)
       values ($1, 'project', $2, 'booking.ch1', 1, 7, 'qjs-sim-1.0', $3, 'completed', 1, 3, '[]', ${createdAt}) on conflict (id) do nothing`,
      [id, mission, verdict],
    ),
  );
const runIds = (uid: string) => as(uid, () => db.query<{ id: string }>("select id from public.runs order by server_seq")).then((r) => r.rows.map((x) => x.id));
// Postgres stores rows compressed, and the budget counts stored bytes: use content that does not compress.
const noise = (bytes: number) => randomBytes(Math.ceil((bytes * 3) / 4)).toString("base64").slice(0, bytes);
const usage = (uid: string) => as(uid, () => db.query<{ s: { bytes: number; budget: number } }>("select public.my_storage() as s")).then((r) => r.rows[0].s);

beforeAll(async () => {
  db = await migratedDb();
  await db.query("insert into auth.users (id) values ($1), ($2), ($3)", [A, B, GONE]);
  await runAs(db, "content_publisher", null, async () => {
    await db.exec(`
      insert into public.tracks (id, title, summary, published) values ('booking', 'Booking', 'x', true);
      insert into public.content_modules (hash, kind, name, source) values ('${KIT}', 'kit', 'booking', 'exports.x = 1;');
      insert into public.exercises (id, track_id, kind, number, title, summary, minutes, published, current_revision, current_hash, scenario_version)
        values ('ch1', 'booking', 'chapter', 1, 'ch1', 'x', 10, true, 1, '${"b".repeat(64)}', 1);
      insert into public.exercise_versions (exercise_id, revision, hash, scenario_version, judge_api, kit_hash, body, scenario_source)
        values ('ch1', 1, '${"b".repeat(64)}', 1, 1, '${KIT}', '{}', 'exports.scenario = {};');
      insert into public.exercise_solutions (exercise_id, revision, files) values ('ch1', 1, '{"reference":{},"alternative":{}}');
    `);
  });
});
afterAll(async () => {
  await db?.close();
});

describe("server ordering", () => {
  it("is assigned by the database and cannot be forged", async () => {
    await as(A, () => db.query("insert into public.progress (data, updated_at, server_seq, server_received_at) values ('{}', now(), 999999, '2000-01-01')"));
    const r = await as(A, () => db.query<{ server_seq: string; server_received_at: Date }>("select server_seq, server_received_at from public.progress"));
    expect(Number(r.rows[0].server_seq)).toBeLessThan(999999);
    expect(new Date(r.rows[0].server_received_at).getFullYear()).toBeGreaterThan(2020);
    const before = Number(r.rows[0].server_seq);
    await as(A, () => db.query("update public.progress set data = '{\"xp\": 1}', updated_at = now()"));
    const after = await as(A, () => db.query<{ server_seq: string }>("select server_seq from public.progress"));
    expect(Number(after.rows[0].server_seq)).toBeGreaterThan(before);
  });

  it("prunes by server order, not by the time a client claimed", async () => {
    // The oldest run claims to be from the future; it is still the first to be pruned.
    await run(A, "run_future0", "failed", "ch1", "'2999-01-01'");
    for (let i = 1; i <= 50; i++) await run(A, `run_order${String(i).padStart(3, "0")}`);
    const ids = await runIds(A);
    expect(ids).toHaveLength(50);
    expect(ids).not.toContain("run_future0");
  });
});

describe("tombstones", () => {
  it("are recorded for pruned and deleted records, visible only to their owner", async () => {
    const mine = await as(A, () => db.query<{ record_key: string }>("select record_key from public.sync_tombstones where table_name = 'runs'"));
    expect(mine.rows.map((r) => r.record_key)).toContain("run_future0");
    const theirs = await as(B, () => db.query("select * from public.sync_tombstones"));
    expect(theirs.rows).toEqual([]);
    await expect(as(A, () => db.query("insert into public.sync_tombstones (user_id, table_name, record_key, server_seq) values ($1, 'runs', 'x', 1)", [A]))).rejects.toThrow(/permission denied/);
  });

  it("stop an offline device from uploading a pruned record again", async () => {
    await run(A, "run_future0");
    expect(await runIds(A)).not.toContain("run_future0");
  });
});

describe("durable first passes", () => {
  it("are recorded on a pass and survive every run being pruned", async () => {
    await run(B, "run_bpass001", "passed");
    for (let i = 0; i < 55; i++) await run(B, `run_bfail${String(i).padStart(3, "0")}`);
    expect(await runIds(B)).not.toContain("run_bpass001");
    const state = await as(B, () => db.query<{ exercise_id: string; first_pass_source: string }>("select exercise_id, first_pass_source from public.user_problem_state"));
    expect(state.rows).toEqual([{ exercise_id: "ch1", first_pass_source: "run" }]);
    await expect(as(B, () => db.query("delete from public.user_problem_state"))).rejects.toThrow(/permission denied/);
  });

  it("keep a reveal after a solve free even when the passing run is gone", async () => {
    const b = await as(B, () => db.query<{ r: { solvedBefore: boolean } }>("select public.reveal_solution('ch1') as r"));
    expect(b.rows[0].r.solvedBefore).toBe(true);
    const a = await as(A, () => db.query<{ r: { solvedBefore: boolean } }>("select public.reveal_solution('ch1') as r"));
    expect(a.rows[0].r.solvedBefore).toBe(false);
  });
});

describe("storage budget", () => {
  it("counts each account's bytes and refuses growth past the budget, with a clear error", async () => {
    const start = await usage(A);
    expect(start.budget).toBe(8388608);
    await db.query("update ops.limits set value = $1 where name = 'account_bytes'", [start.bytes + 6000]);
    await as(A, () => db.query(`insert into public.workspaces (key, files, seed, updated_at) values ('project', $1, 1, now())`, [JSON.stringify({ "a.ts": noise(2000) })]));
    expect((await usage(A)).bytes).toBeGreaterThan(start.bytes + 2000);
    await expect(
      as(A, () => db.query(`update public.workspaces set files = $1, updated_at = now() where key = 'project'`, [JSON.stringify({ "a.ts": noise(9000) })])),
    ).rejects.toThrow(/Cloud storage for this account is full/);
    // A shrinking write is always accepted, and the refused one changed nothing.
    await as(A, () => db.query(`update public.workspaces set files = '{"a.ts": "small"}', updated_at = now() where key = 'project'`));
    expect((await usage(A)).bytes).toBeLessThan(start.bytes + 2000);
    await db.query("update ops.limits set value = 8388608 where name = 'account_bytes'");
  });

  it("does not count a duplicate skipped by ON CONFLICT DO NOTHING", async () => {
    const insert = () =>
      as(B, () => db.query(`insert into public.checkpoints (id, workspace_key, label, files, created_at) values ('cp_dup00001', 'project', 'Mine', '{"a.ts":"z"}', now()) on conflict (id) do nothing`));
    await insert();
    const once = (await usage(B)).bytes;
    await insert();
    await insert();
    expect((await usage(B)).bytes).toBe(once);
  });

  it("is private to the account", async () => {
    expect((await as(B, () => db.query("select * from public.account_usage where user_id = $1", [A]))).rows).toEqual([]);
    await expect(as(A, () => db.query("update public.account_usage set bytes = 0"))).rejects.toThrow(/permission denied/);
  });
});

describe("deleting an account", () => {
  it("removes its data without tripping tombstones or usage", async () => {
    await as(GONE, () => db.query(`insert into public.checkpoints (id, workspace_key, label, files, created_at) values ('cp_gone0001', 'project', 'x', '{}', now())`));
    await run(GONE, "run_gone0001", "passed");
    await db.query("delete from auth.users where id = $1", [GONE]);
    for (const t of ["checkpoints", "runs", "sync_tombstones", "user_problem_state", "account_usage"]) {
      const r = await db.query(`select 1 from public.${t} where user_id = $1`, [GONE]);
      expect(r.rows, t).toEqual([]);
    }
  });
});
