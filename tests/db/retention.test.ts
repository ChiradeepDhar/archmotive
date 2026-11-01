// Safe retention (migration 0016), against real PostgreSQL: nothing changes without a recent
// verified restore; dry runs only count; payloads are compacted in bounded, repeatable batches; and
// achievements, reveal outcomes, write-ups and saved work are untouched.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs } from "./harness";

const A = "11111111-1111-4111-8111-111111111111";
const LAB = "lab:harbour-duplicate-confirmations";
const SHA = "c".repeat(64);
let db: PGlite;
type Result = { status: string; dry_run: boolean; counts: Record<string, number>; detail?: string };
const retention = (batch: number, dryRun: boolean) => db.query<{ r: Result }>("select ops.run_retention($1, $2) as r", [batch, dryRun]).then((r) => r.rows[0].r);
const submit = (id: string, verdict: string) =>
  runAs(db, "authenticated", A, () =>
    db.query(
      `insert into public.lab_submissions (id, lab_id, revision, patch, patch_sha256, verdict, criteria, writeup, active_ms, runtime_version)
       values ($1, $2, 1, 'diff --git a/x b/x\n+fix', $3, $4, '[{"id":"fixed","status":"passed","summary":"long detail","failed":[]}]', '{"rootCause":"mine"}', 1000, 'lab-1')`,
      [id, LAB, SHA, verdict],
    ),
  );
const verify = () => db.query(`insert into ops.backup_verifications (dump_sha256, dump_bytes, tables, status) values ($1, 100, '{}', 'verified')`, [SHA]);

beforeAll(async () => {
  db = await migratedDb();
  // These tests write many rows at once; fair-use allowances (0019) are tested in fair-use.test.ts.
  await db.query("update ops.limits set value = 1000000 where name like 'quota\_%'");
  await db.query("insert into auth.users (id) values ($1)", [A]);
  await runAs(db, "content_publisher", null, async () => {
    await db.exec(`
      insert into public.tracks (id, title, summary, published) values ('labs', 'Labs', 'x', true);
      insert into public.content_modules (hash, kind, name, source) values ('${"b".repeat(64)}', 'repo', 'r', '{}');
      insert into public.exercises (id, track_id, kind, title, summary, minutes, level, published, current_revision, current_hash, scenario_version)
        values ('${LAB}', 'labs', 'lab', 'x', 'x', 40, 'sde1', true, 1, '${SHA}', 1);
      insert into public.exercise_versions (exercise_id, revision, hash, scenario_version, judge_api, kit_hash, body, scenario_source)
        values ('${LAB}', 1, '${SHA}', 1, 1, '${"b".repeat(64)}', '{}', 'module.exports = {};');
      insert into public.exercise_solutions (exercise_id, revision, files) values ('${LAB}', 1, '{"reference":{},"alternative":{}}');
    `);
  });
  for (let i = 0; i < 5; i++) await submit(`sub_failed00${i}`, "failed");
  await submit("sub_passed001", "passed");
  // Submissions as old as the windows: failed ones 8 days, the passed one 10 days (not yet due).
  await db.query("update public.lab_submissions set payload_expires_at = now() - interval '1 day' where verdict = 'failed'");
  await db.query("update public.lab_submissions set payload_expires_at = now() + interval '20 days' where verdict = 'passed'");
});
afterAll(async () => {
  await db?.close();
});

describe("retention", () => {
  it("sets payload expiry on new submissions by verdict", async () => {
    await submit("sub_fresh0001", "failed");
    const r = await db.query<{ days: number }>("select round(extract(epoch from payload_expires_at - now()) / 86400) as days from public.lab_submissions where id = 'sub_fresh0001'");
    expect(Number(r.rows[0].days)).toBe(7);
    await db.query("delete from public.lab_submissions where id = 'sub_fresh0001'");
  });

  it("only counts in a dry run", async () => {
    const r = await retention(300, true);
    expect(r).toMatchObject({ status: "completed", dry_run: true });
    expect(r.counts.lab_payloads).toBe(5);
    expect(r.counts.lab_payload_bytes).toBeGreaterThan(0);
    const untouched = await db.query("select 1 from public.lab_submissions where payload_compacted_at is not null");
    expect(untouched.rows).toEqual([]);
  });

  it("refuses to change anything without a recent verified restore, and records the refusal", async () => {
    await db.query(`insert into ops.backup_verifications (dump_sha256, dump_bytes, tables, status, verified_at) values ($1, 1, '{}', 'verified', now() - interval '3 days')`, [SHA]);
    const r = await retention(300, false);
    expect(r.status).toBe("refused");
    expect((await db.query("select 1 from public.lab_submissions where payload_compacted_at is not null")).rows).toEqual([]);
    const ledger = await db.query<{ status: string }>("select status from ops.retention_runs order by id desc limit 1");
    expect(ledger.rows[0].status).toBe("refused");
  });

  it("compacts in bounded batches, keeps what matters, and is safe to repeat", async () => {
    await verify();
    const before = await db.query<{ bytes: string }>("select bytes from public.account_usage where user_id = $1", [A]);
    expect((await retention(2, false)).counts.lab_payloads).toBe(2);
    expect((await retention(2, false)).counts.lab_payloads).toBe(2);
    expect((await retention(2, false)).counts.lab_payloads).toBe(1);
    expect((await retention(2, false)).counts.lab_payloads).toBe(0);
    const rows = await db.query<{ id: string; patch: string; criteria: unknown; writeup: unknown; verdict: string; patch_sha256: string }>(
      "select id, patch, criteria, writeup, verdict, patch_sha256 from public.lab_submissions order by id",
    );
    for (const r of rows.rows.filter((x) => x.verdict === "failed")) {
      expect(r).toMatchObject({ patch: "", criteria: [{ id: "fixed", status: "passed" }], writeup: { rootCause: "mine" }, patch_sha256: SHA });
    }
    expect(rows.rows.find((x) => x.verdict === "passed")?.patch).toContain("+fix");
    const after = await db.query<{ bytes: string }>("select bytes from public.account_usage where user_id = $1", [A]);
    expect(Number(after.rows[0].bytes)).toBeLessThan(Number(before.rows[0].bytes));
  });

  it("keeps the first pass and the reveal outcome", async () => {
    const state = await runAs(db, "authenticated", A, () => db.query("select exercise_id from public.user_problem_state"));
    expect(state.rows).toEqual([{ exercise_id: LAB }]);
    const r = await runAs(db, "authenticated", A, () => db.query<{ r: { solvedBefore: boolean } }>("select public.reveal_solution($1) as r", [LAB]));
    expect(r.rows[0].r.solvedBefore).toBe(true);
  });

  it("clears old run check details and old tombstones, and nothing else", async () => {
    await runAs(db, "authenticated", A, () =>
      db.query(`insert into public.runs (id, workspace_key, mission_id, scenario_id, scenario_version, seed, runner_version, verdict, run_status, passed, total, checks, created_at)
                values ('run_old000001', 'project', 'ch1', 's', 1, 1, 'v', 'failed', 'completed', 0, 1, '[{"id":"c1"}]', now()),
                       ('run_new000001', 'project', 'ch1', 's', 1, 1, 'v', 'failed', 'completed', 0, 1, '[{"id":"c1"}]', now())`),
    );
    await db.query("alter table public.runs disable trigger runs_c_receipt");
    await db.query("update public.runs set server_received_at = now() - interval '20 days' where id = 'run_old000001'");
    await db.query("alter table public.runs enable trigger runs_c_receipt");
    await db.query("insert into public.sync_tombstones (user_id, table_name, record_key, server_seq, deleted_at) values ($1, 'runs', 'run_ancient01', 1, now() - interval '100 days')", [A]);
    await db.query(`insert into public.workspaces (user_id, key, files, seed, updated_at) values ($1, 'project', '{"a.ts":"keep me"}', 1, now())`, [A]);
    const r = await retention(300, false);
    expect(r.counts).toMatchObject({ run_checks: 1, tombstones: 1 });
    const runs = await db.query<{ id: string; checks: unknown }>("select id, checks from public.runs order by id");
    expect(runs.rows).toEqual([{ id: "run_new000001", checks: [{ id: "c1" }] }, { id: "run_old000001", checks: [] }]);
    const ws = await db.query<{ files: unknown }>("select files from public.workspaces where user_id = $1", [A]);
    expect(ws.rows[0].files).toEqual({ "a.ts": "keep me" });
  });

  it("is out of reach of learners and visitors", async () => {
    for (const [role, uid] of [["anon", null], ["authenticated", A]] as const) {
      await expect(runAs(db, role, uid, () => db.query("select ops.run_retention(10, true)"))).rejects.toThrow(/permission denied/);
    }
  });
});
