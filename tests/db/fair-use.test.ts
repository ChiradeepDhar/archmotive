// Fair use and Premium content (migrations 0019 and 0020), against real PostgreSQL:
// - every learner's writes and loads have daily and per-minute allowances, and the site a daily
//   write ceiling; refusals are 54000 with a retry hint, roll back their own count, and never apply
//   to jobs or the service role;
// - exercise bodies and lab repositories need a signed-in learner, and Premium ones an entitlement;
// - a lesson is Premium by its latest activated release, not by its asset;
// - after 0020, bodies and repositories are no longer readable directly.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs, type Role } from "./harness";

const FREE = "11111111-1111-4111-8111-111111111111";
const PAID = "22222222-2222-4222-8222-222222222222";
const KIT = "a".repeat(64);
const REPO = "b".repeat(64);
const PREMIUM_REPO = "c".repeat(64);
const H = (c: string) => c.repeat(64);
// Academy assets are content-addressed: the hash must be the SHA-256 of the body.
const FREE_BODY = '{"slug":"free"}';
const PAID_BODY = '{"slug":"paid"}';
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const LESSON_FREE = sha(FREE_BODY);
const LESSON_PAID = sha(PAID_BODY);

let db: PGlite;
const as = <T>(role: Role, uid: string | null, fn: () => Promise<T>) => runAs(db, role, uid, fn);
const limit = (name: string, value: number) => db.query("update ops.limits set value = $2 where name = $1", [name, value]);
const save = (uid: string, key: string) =>
  as("authenticated", uid, () => db.query(`insert into public.workspaces (key, files, seed, updated_at) values ($1, '{}', 1, now()) on conflict (user_id, key) do update set updated_at = now()`, [key]));

beforeAll(async () => {
  db = await migratedDb();
  await db.query(`insert into auth.users (id, email) values ($1, 'free@example.test'), ($2, 'paid@example.test')`, [FREE, PAID]);
  await db.query(`insert into public.entitlements (user_id, plan, source) values ($1, 'premium', 'pilot')`, [PAID]);
  await as("content_publisher", null, async () => {
    await db.exec(`
      insert into public.tracks (id, title, summary, published) values ('booking', 'Booking', 'A growing service.', true), ('labs', 'Labs', 'Repositories.', true);
      insert into public.content_modules (hash, kind, name, source) values
        ('${KIT}', 'kit', 'booking', 'exports.kit = 1;'),
        ('${REPO}', 'repo', 'harbour', '{"src/a.ts":"free repo"}'),
        ('${PREMIUM_REPO}', 'repo', 'harbour', '{"src/a.ts":"premium repo"}');
      insert into public.exercises (id, track_id, kind, number, title, summary, concepts, minutes, premium, published, current_revision, current_hash, scenario_version)
      values
        ('ch1', 'booking', 'chapter', 1, 'First launch', 'Free.', '{}', 15, false, true, 1, '${H("1")}', 1),
        ('drill:vip', 'booking', 'drill', null, 'VIP', 'Premium.', '{}', 10, true, true, 1, '${H("2")}', 1);
      insert into public.exercises (id, track_id, kind, level, title, summary, concepts, minutes, premium, published, current_revision, current_hash, scenario_version)
      values
        ('lab:free', 'labs', 'lab', 'sde1', 'Free lab', 'Free.', '{}', 30, false, true, 1, '${H("3")}', 1),
        ('lab:paid', 'labs', 'lab', 'sde1', 'Paid lab', 'Premium.', '{}', 30, true, true, 1, '${H("4")}', 1);
      insert into public.exercise_versions (exercise_id, revision, hash, scenario_version, judge_api, kit_hash, body, scenario_source)
      values
        ('ch1', 1, '${H("1")}', 1, 1, '${KIT}', '{"title":"First launch"}', 'exports.s = 1;'),
        ('drill:vip', 1, '${H("2")}', 1, 1, '${KIT}', '{"title":"VIP"}', 'exports.s = 2;'),
        ('lab:free', 1, '${H("3")}', 1, 1, '${REPO}', '{"title":"Free lab"}', 'exports.c = 1;'),
        ('lab:paid', 1, '${H("4")}', 1, 1, '${PREMIUM_REPO}', '{"title":"Paid lab"}', 'exports.c = 2;');
      insert into public.academy_assets (sha256, kind, body, bytes) values ('${LESSON_FREE}', 'lesson', '${FREE_BODY}', ${FREE_BODY.length}), ('${LESSON_PAID}', 'lesson', '${PAID_BODY}', ${PAID_BODY.length});
      insert into public.academy_releases (revision, catalog, asset_hashes, premium_hashes) values ('${H("9")}', '{}', '{${LESSON_FREE},${LESSON_PAID}}', '{${LESSON_PAID}}');
    `);
    await db.query(`select public.academy_activate_release($1)`, [H("9")]);
  });
});
afterAll(async () => {
  await db?.close();
});

const body = (uid: string | null, id: string) =>
  as(uid ? "authenticated" : "anon", uid, () => db.query<{ b: { exercise_id: string; body: { title: string } } }>("select public.exercise_body($1, 1) as b", [id])).then((r) => r.rows[0].b);
const repo = (uid: string, hash: string) => as("authenticated", uid, () => db.query<{ s: string }>("select public.content_module($1) as s", [hash])).then((r) => r.rows[0].s);
const lesson = (uid: string, sha: string) => as("authenticated", uid, () => db.query<{ b: string }>("select public.academy_asset($1) as b", [sha])).then((r) => r.rows[0].b);

describe("exercise bodies and repositories", () => {
  it("serve free content to any signed-in learner, and Premium content only with an entitlement", async () => {
    expect((await body(FREE, "ch1")).body.title).toBe("First launch");
    await expect(body(FREE, "drill:vip")).rejects.toThrow(/premium exercise/);
    expect((await body(PAID, "drill:vip")).body.title).toBe("VIP");
    expect(await repo(FREE, REPO)).toContain("free repo");
    await expect(repo(FREE, PREMIUM_REPO)).rejects.toThrow(/premium content/);
    expect(await repo(PAID, PREMIUM_REPO)).toContain("premium repo");
    expect(await repo(FREE, KIT)).toContain("kit");
  });

  it("refuse signed-out visitors", async () => {
    await expect(body(null, "ch1")).rejects.toThrow(/permission denied/);
    await expect(as("anon", null, () => db.query("select public.content_module($1)", [REPO]))).rejects.toThrow(/permission denied/);
  });
});

describe("Premium lessons", () => {
  it("follow the latest activated release: free lessons for everyone signed in, Premium ones with an entitlement", async () => {
    expect(await lesson(FREE, LESSON_FREE)).toContain("free");
    await expect(lesson(FREE, LESSON_PAID)).rejects.toThrow(/Premium lesson/);
    expect(await lesson(PAID, LESSON_PAID)).toContain("paid");
  });

  it("become free when a newer release no longer marks them Premium", async () => {
    await as("content_publisher", null, async () => {
      await db.query(`insert into public.academy_releases (revision, catalog, asset_hashes, premium_hashes) values ($1, '{}', $2, '{}')`, [H("8"), [LESSON_FREE, LESSON_PAID]]);
      await db.query(`select public.academy_activate_release($1)`, [H("8")]);
    });
    expect(await lesson(FREE, LESSON_PAID)).toContain("paid");
  });

  it("rejects a release whose Premium list names assets outside it", async () => {
    await expect(
      as("content_publisher", null, () => db.query(`insert into public.academy_releases (revision, catalog, asset_hashes, premium_hashes) values ($1, '{}', $2, $3)`, [H("7"), [LESSON_FREE], [LESSON_PAID]])),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("fair use", () => {
  it("allows the daily allowance, then refuses with a retry hint, rolling back the refused count", async () => {
    await limit("quota_drafts_daily", 3);
    for (const k of ["drill:a", "drill:b", "drill:c"]) await save(FREE, k);
    const refused = await save(FREE, "drill:d").catch((e: { code?: string; hint?: string; message: string }) => e);
    expect(refused).toMatchObject({ code: "54000" });
    expect((refused as { hint?: string }).hint).toMatch(/^retry_after=\d+$/);
    const used = await db.query<{ used: number }>("select used from ops.quota_usage where user_id = $1 and bucket = 'drafts'", [FREE]);
    expect(used.rows[0].used).toBe(3);
    // Another learner is unaffected.
    await save(PAID, "drill:a");
    await limit("quota_drafts_daily", 3000);
  });

  it("refuses a burst within one minute", async () => {
    await limit("quota_runs_minute", 2);
    const run = (i: number) =>
      as("authenticated", PAID, () =>
        db.query(
          `insert into public.runs (id, workspace_key, mission_id, scenario_id, scenario_version, seed, runner_version, verdict, run_status, passed, total, checks, created_at)
           values ('run_' || substr(md5(random()::text), 1, 12), 'drill:a', 'drill:a', 's', 1, $1, 'r', 'failed', 'completed', 0, 1, '[]', now())`,
          [i],
        ),
      );
    await run(1);
    await run(2);
    await expect(run(3)).rejects.toMatchObject({ code: "54000" });
    await limit("quota_runs_minute", 60);
  });

  it("counts content loads, and pauses every learner's writes at the site ceiling", async () => {
    await limit("quota_loads_daily", 1);
    await db.query("delete from ops.quota_usage where bucket = 'loads'");
    await body(PAID, "ch1");
    await expect(body(PAID, "ch1")).rejects.toMatchObject({ code: "54000" });
    await limit("quota_loads_daily", 2000);

    const total = await db.query<{ writes: string }>("select writes from ops.quota_site");
    await limit("quota_site_writes_daily", Number(total.rows[0].writes));
    await expect(save(PAID, "drill:z")).rejects.toThrow(/paused for today/);
    await limit("quota_site_writes_daily", 300000);
  });

  it("never counts writes without a learner (jobs, migrations, the service role)", async () => {
    await limit("quota_drafts_daily", 0);
    // As a job or the service role would: no signed-in learner on the connection.
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
    await db.query(`insert into public.workspaces (user_id, key, files, seed, updated_at) values ($1, 'drill:job', '{}', 1, now())`, [FREE]);
    await limit("quota_drafts_daily", 3000);
  });

  it("is closed to the API: learners cannot read or reset their counters", async () => {
    await expect(as("authenticated", FREE, () => db.query("select * from ops.quota_usage"))).rejects.toThrow(/permission denied/);
    await expect(as("authenticated", FREE, () => db.query("select ops.take_quota($1, 'drafts')", [FREE]))).rejects.toThrow(/permission denied/);
  });

  it("prunes old counters", async () => {
    await db.query(`insert into ops.quota_usage (user_id, bucket, day, used, minute) values ($1, 'runs', current_date - 5, 9, now())`, [FREE]);
    await db.query("select ops.prune_quota()");
    const r = await db.query("select 1 from ops.quota_usage where day < current_date - 2");
    expect(r.rows).toHaveLength(0);
  });
});

describe("0020 on a database whose read policies have other names", () => {
  it("removes every visitor and learner read policy by what it is, keeps the publisher's, and can run twice", async () => {
    const old = await migratedDb("0019_premium_and_fair_use.sql");
    try {
      // As production was: the single read policy from 0002, under its original name, plus a stray one.
      await old.exec(`
        drop policy "Visitors read free published content" on public.exercise_versions;
        drop policy "Learners read free content, and premium content with an entitlement" on public.exercise_versions;
        create policy "Free content is public; premium content needs an entitlement" on public.exercise_versions for select to anon, authenticated using (true);
        create policy "Anyone reads modules" on public.content_modules for select using (true);
      `);
      const sql = readFileSync(new URL("../../supabase/migrations/0020_close_direct_content_reads.sql", import.meta.url), "utf8");
      await old.exec(sql);
      await old.exec(sql);
      const left = await old.query<{ tablename: string; policyname: string }>(
        `select tablename, policyname from pg_policies where schemaname = 'public' and tablename in ('exercise_versions', 'content_modules') order by 1, 2`,
      );
      expect(left.rows).toEqual([
        { tablename: "content_modules", policyname: "Kits are public" },
        { tablename: "content_modules", policyname: "Publisher adds modules" },
        { tablename: "content_modules", policyname: "Publisher reads modules" },
        { tablename: "exercise_versions", policyname: "Publisher adds versions" },
        { tablename: "exercise_versions", policyname: "Publisher reads versions" },
      ]);
      await expect(runAs(old, "anon", null, () => old.query("select 1 from public.exercise_versions"))).rejects.toThrow(/permission denied/);
    } finally {
      await old.close();
    }
  });
});

describe("after 0020, nothing heavy is readable directly", () => {
  it.each(["anon", "authenticated"] as const)("%s cannot read exercise bodies or repositories from the tables", async (role) => {
    const uid = role === "anon" ? null : PAID;
    await expect(as(role, uid, () => db.query("select body from public.exercise_versions"))).rejects.toThrow(/permission denied/);
    const modules = await as(role, uid, () => db.query<{ kind: string }>("select kind from public.content_modules"));
    expect(modules.rows.map((r) => r.kind)).toEqual(["kit"]);
  });
});
