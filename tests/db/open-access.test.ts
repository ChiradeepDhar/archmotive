// The open-access switch (migration 0021), against real PostgreSQL: one row opens every Premium
// exercise, lab repository, lesson and solution to signed-in learners, and closes them again.
// Sign-in, fair use and the AI coach's entitlement check are unchanged either way.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs, type Role } from "./harness";

const FREE = "11111111-1111-4111-8111-111111111111";
const PAID = "22222222-2222-4222-8222-222222222222";
const KIT = "a".repeat(64);
const PREMIUM_REPO = "c".repeat(64);
const H = (c: string) => c.repeat(64);
const PAID_BODY = '{"slug":"paid"}';
const LESSON_PAID = createHash("sha256").update(PAID_BODY).digest("hex");

let db: PGlite;
const as = <T>(role: Role, uid: string | null, fn: () => Promise<T>) => runAs(db, role, uid, fn);
const setOpen = (on: boolean) => db.query(`update public.site_flags set enabled = $1, updated_at = now() where name = 'open_access'`, [on]);

beforeAll(async () => {
  db = await migratedDb();
  await db.query(`insert into auth.users (id, email) values ($1, 'free@example.test'), ($2, 'paid@example.test')`, [FREE, PAID]);
  await db.query(`insert into public.entitlements (user_id, plan, source) values ($1, 'premium', 'pilot')`, [PAID]);
  await as("content_publisher", null, async () => {
    await db.exec(`
      insert into public.tracks (id, title, summary, published) values ('booking', 'Booking', 'A growing service.', true), ('labs', 'Labs', 'Repositories.', true);
      insert into public.content_modules (hash, kind, name, source) values
        ('${KIT}', 'kit', 'booking', 'exports.kit = 1;'),
        ('${PREMIUM_REPO}', 'repo', 'harbour', '{"src/a.ts":"premium repo"}');
      insert into public.exercises (id, track_id, kind, title, summary, concepts, minutes, premium, published, current_revision, current_hash, scenario_version)
        values ('drill:vip', 'booking', 'drill', 'VIP', 'Premium.', '{}', 10, true, true, 1, '${H("2")}', 1);
      insert into public.exercises (id, track_id, kind, level, title, summary, concepts, minutes, premium, published, current_revision, current_hash, scenario_version)
        values ('lab:paid', 'labs', 'lab', 'sde1', 'Paid lab', 'Premium.', '{}', 30, true, true, 1, '${H("4")}', 1);
      insert into public.exercise_versions (exercise_id, revision, hash, scenario_version, judge_api, kit_hash, body, scenario_source) values
        ('drill:vip', 1, '${H("2")}', 1, 1, '${KIT}', '{"title":"VIP"}', 'exports.s = 2;'),
        ('lab:paid', 1, '${H("4")}', 1, 1, '${PREMIUM_REPO}', '{"title":"Paid lab"}', 'exports.c = 2;');
      insert into public.exercise_solutions (exercise_id, revision, files) values ('drill:vip', 1, '{"reference":{"src/a.js":"// the answer"}}');
      insert into public.academy_assets (sha256, kind, body, bytes) values ('${LESSON_PAID}', 'lesson', '${PAID_BODY}', ${PAID_BODY.length});
      insert into public.academy_releases (revision, catalog, asset_hashes, premium_hashes) values ('${H("9")}', '{}', '{${LESSON_PAID}}', '{${LESSON_PAID}}');
    `);
    await db.query(`select public.academy_activate_release($1)`, [H("9")]);
  });
});
afterAll(async () => {
  await db?.close();
});

/** Each Premium read a learner can make, resolved to "open" or "refused" (42501 only). */
const READS = {
  exercise: `select public.exercise_body('drill:vip', 1)`,
  repository: `select public.content_module('${PREMIUM_REPO}')`,
  lesson: `select public.academy_asset('${LESSON_PAID}')`,
  solution: `select public.reveal_solution('drill:vip')`,
};
const access = async (uid: string) => {
  const out: Record<string, string> = {};
  for (const [what, sql] of Object.entries(READS)) {
    out[what] = await as("authenticated", uid, () => db.query(sql)).then(
      () => "open",
      (e: Error & { code?: string }) => (e.code === "42501" ? "refused" : Promise.reject(e)),
    );
  }
  return out;
};
const ALL_OPEN = { exercise: "open", repository: "open", lesson: "open", solution: "open" };
const ALL_REFUSED = { exercise: "refused", repository: "refused", lesson: "refused", solution: "refused" };

describe("the switch itself", () => {
  it("starts off, so applying the migration changes nothing", async () => {
    const r = await db.query<{ enabled: boolean }>(`select enabled from public.site_flags where name = 'open_access'`);
    expect(r.rows).toEqual([{ enabled: false }]);
    expect(await access(FREE)).toEqual(ALL_REFUSED);
  });

  it.each(["anon", "authenticated"] as const)("%s can read it, so the site can follow it before sign-in", async (role) => {
    const r = await as(role, role === "anon" ? null : FREE, () => db.query<{ name: string; enabled: boolean }>(`select name, enabled from public.site_flags`));
    expect(r.rows).toEqual([{ name: "open_access", enabled: false }]);
  });

  it.each([
    ["anon", null],
    ["authenticated", FREE],
    ["content_publisher", null],
  ] as const)("%s cannot turn it on or add a flag", async (role, uid) => {
    await expect(as(role, uid, () => db.query(`update public.site_flags set enabled = true`))).rejects.toThrow(/permission denied/);
    await expect(as(role, uid, () => db.query(`insert into public.site_flags (name, note) values ('other', 'x')`))).rejects.toThrow(/permission denied/);
    expect((await db.query<{ enabled: boolean }>(`select enabled from public.site_flags where name = 'open_access'`)).rows[0].enabled).toBe(false);
  });

  it("has_premium still runs with the caller's rights, and visitors still cannot call it", async () => {
    const r = await db.query<{ definer: boolean }>(`select prosecdef as definer from pg_proc where proname = 'has_premium'`);
    expect(r.rows).toEqual([{ definer: false }]);
    await expect(as("anon", null, () => db.query(`select public.has_premium()`))).rejects.toThrow(/permission denied/);
  });
});

describe("while it is on", () => {
  beforeAll(() => setOpen(true));
  afterAll(() => setOpen(false));

  it("a learner without Premium opens every Premium exercise, repository, lesson and solution", async () => {
    expect(await access(FREE)).toEqual(ALL_OPEN);
  });

  it("Premium learners are unaffected", async () => {
    expect(await access(PAID)).toEqual(ALL_OPEN);
  });

  it("visitors still need to sign in", async () => {
    await expect(as("anon", null, () => db.query(READS.exercise))).rejects.toThrow(/permission denied/);
    await expect(as("anon", null, () => db.query(READS.lesson))).rejects.toThrow(/permission denied/);
  });

  it("every load still counts against the learner's fair-use allowance", async () => {
    const used = () => db.query<{ used: number }>(`select used from ops.quota_usage where user_id = $1 and bucket = 'loads'`, [FREE]).then((r) => Number(r.rows[0]?.used ?? 0));
    const before = await used();
    await as("authenticated", FREE, () => db.query(READS.lesson));
    expect(await used()).toBe(before + 1);
  });

  it("the AI coach still needs a real entitlement, because it costs money", async () => {
    const r = await as("service_role", null, () => db.query<{ r: string }>(`select public.ai_reserve($1, 1, 5, 5, 1000000, 0) as r`, [FREE]));
    expect(r.rows[0].r).toBe("not_premium");
  });

  it("no entitlement is written: turning it off is a full revert", async () => {
    const r = await db.query(`select 1 from public.entitlements where user_id = $1`, [FREE]);
    expect(r.rows).toEqual([]);
  });
});

describe("turning it off again", () => {
  it("restores Premium exactly: refused without an entitlement, open with one", async () => {
    await setOpen(true);
    expect(await access(FREE)).toEqual(ALL_OPEN);
    await setOpen(false);
    expect(await access(FREE)).toEqual(ALL_REFUSED);
    expect(await access(PAID)).toEqual(ALL_OPEN);
  });
});
