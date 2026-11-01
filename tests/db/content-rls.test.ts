// The content registry, tested against real PostgreSQL. Browsers read published content only,
// premium content needs an entitlement, answer keys never leave the server, and the publisher
// can add content but cannot rewrite history or touch learner data.
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs, type Role } from "./harness";

const A = "11111111-1111-4111-8111-111111111111";
const KIT = "a".repeat(64);
const H = (c: string) => c.repeat(64);

let db: PGlite;
const as = <T>(role: Role, uid: string | null, fn: () => Promise<T>) => runAs(db, role, uid, fn);

beforeAll(async () => {
  db = await migratedDb();
  await db.query(`insert into auth.users (id, email) values ($1, 'a@example.test')`, [A]);
  await as("content_publisher", null, async () => {
    await db.exec(`
      insert into public.concepts (id, title, summary) values ('invariants', 'Invariants', 'Rules kept under every input.');
      insert into public.tracks (id, title, summary, published) values ('booking', 'Booking', 'A growing service.', true);
      insert into public.content_modules (hash, kind, name, source) values ('${KIT}', 'kit', 'booking', 'exports.x = 1;');
      insert into public.exercises (id, track_id, kind, number, title, summary, concepts, minutes, premium, published, current_revision, current_hash, scenario_version)
      values
        ('ch1', 'booking', 'chapter', 1, 'First launch', 'Six people arrive for a four-seat cruise: overbooked.', '{invariants}', 15, false, true, 1, '${H("1")}', 1),
        ('drill:vip', 'booking', 'drill', null, 'VIP lounge', 'A premium-only incident.', '{invariants}', 10, true, true, 1, '${H("2")}', 1),
        ('drill:draft', 'booking', 'drill', null, 'Unreleased', 'Not published yet.', '{invariants}', 10, false, false, 1, '${H("3")}', 1);
      insert into public.exercise_versions (exercise_id, revision, hash, scenario_version, judge_api, kit_hash, body, scenario_source)
      values
        ('ch1', 1, '${H("1")}', 1, 1, '${KIT}', '{"title":"First launch"}', 'exports.scenario = {};'),
        ('drill:vip', 1, '${H("2")}', 1, 1, '${KIT}', '{"title":"VIP lounge"}', 'exports.scenario = {};'),
        ('drill:draft', 1, '${H("3")}', 1, 1, '${KIT}', '{"title":"Unreleased"}', 'exports.scenario = {};');
      insert into public.exercise_solutions (exercise_id, revision, files) values ('ch1', 1, '{"src/reservations.js":"// the answer"}');
    `);
  });
});

const ids = (rows: { id?: string; exercise_id?: string }[]) => rows.map((r) => r.id ?? r.exercise_id).sort();

describe("browsers read published content only", () => {
  it.each(["anon", "authenticated"] as const)("%s lists published exercises, including premium ones, but not drafts", async (role) => {
    const r = await as(role, role === "anon" ? null : A, () => db.query<{ id: string }>(`select id from public.exercises`));
    expect(ids(r.rows)).toEqual(["ch1", "drill:vip"]);
  });

  it.each(["anon", "authenticated"] as const)("%s cannot read exercise bodies directly (0020: only through exercise_body)", async (role) => {
    await expect(as(role, role === "anon" ? null : A, () => db.query(`select exercise_id from public.exercise_versions`))).rejects.toThrow(/permission denied/);
  });

  it("a signed-in learner reads free content through exercise_body, not premium or draft content", async () => {
    const r = await as("authenticated", A, () => db.query<{ b: { exercise_id: string } }>(`select public.exercise_body('ch1', 1) as b`));
    expect(r.rows[0].b.exercise_id).toBe("ch1");
    await expect(as("authenticated", A, () => db.query(`select public.exercise_body('drill:vip', 1)`))).rejects.toThrow(/premium exercise/);
    await expect(as("authenticated", A, () => db.query(`select public.exercise_body('drill:draft', 1)`))).rejects.toThrow(/unknown exercise/);
  });

  it("anyone can read kits, concepts and published tracks", async () => {
    const r = await as("anon", null, () =>
      db.query<{ n: number }>(`select (select count(*) from public.content_modules) + (select count(*) from public.concepts) + (select count(*) from public.tracks) as n`),
    );
    expect(Number(r.rows[0].n)).toBe(3);
  });

  it("full-text search finds exercises by their words", async () => {
    const r = await as("anon", null, () => db.query<{ id: string }>(`select id from public.exercises where search @@ websearch_to_tsquery('english', 'overbooked cruise')`));
    expect(ids(r.rows)).toEqual(["ch1"]);
  });
});

describe("answer keys never reach a browser", () => {
  it.each(["anon", "authenticated"] as const)("%s cannot read solutions", async (role) => {
    await expect(as(role, role === "anon" ? null : A, () => db.query(`select * from public.exercise_solutions`))).rejects.toThrow(/permission denied/);
  });
});

describe("browsers cannot change content", () => {
  it.each([
    ["exercises", `update public.exercises set premium = false where id = 'drill:vip'`],
    ["exercise_versions", `insert into public.exercise_versions (exercise_id, revision, hash, scenario_version, judge_api, kit_hash, body, scenario_source) values ('ch1', 2, '${H("9")}', 1, 1, '${KIT}', '{}', 'x')`],
    ["content_modules", `insert into public.content_modules (hash, kind, name, source) values ('${H("8")}', 'kit', 'evil', 'x')`],
    ["exercises (delete)", `delete from public.exercises`],
  ])("authenticated cannot write %s", async (_t, sql) => {
    await expect(as("authenticated", A, () => db.query(sql))).rejects.toThrow(/permission denied/);
  });
});

describe("the publisher adds content but cannot rewrite history or reach learner data", () => {
  it("adds a new revision and moves the catalog to it", async () => {
    await as("content_publisher", null, async () => {
      await db.query(
        `insert into public.exercise_versions (exercise_id, revision, hash, scenario_version, judge_api, kit_hash, body, scenario_source) values ('ch1', 2, '${H("4")}', 1, 1, '${KIT}', '{"title":"First launch v2"}', 'exports.scenario = {};')`,
      );
      await db.query(`update public.exercises set current_revision = 2, current_hash = '${H("4")}' where id = 'ch1'`);
    });
    const r = await as("anon", null, () => db.query<{ current_revision: number }>(`select current_revision from public.exercises where id = 'ch1'`));
    expect(r.rows[0].current_revision).toBe(2);
  });

  it.each([
    ["update a published version", `update public.exercise_versions set body = '{}' where exercise_id = 'ch1'`],
    ["delete a published version", `delete from public.exercise_versions where exercise_id = 'ch1'`],
    ["delete an exercise", `delete from public.exercises where id = 'ch1'`],
    ["replace a kit", `update public.content_modules set source = 'x'`],
    ["truncate", `truncate public.exercise_versions`],
    ["read learner workspaces", `select * from public.workspaces`],
    ["read learner progress", `select * from public.progress`],
  ])("cannot %s", async (_t, sql) => {
    await expect(as("content_publisher", null, () => db.query(sql))).rejects.toThrow(/permission denied/);
  });

  it("rejects malformed ids and hashes", async () => {
    await expect(
      as("content_publisher", null, () => db.query(`insert into public.content_modules (hash, kind, name, source) values ('not-a-hash', 'kit', 'x', 'x')`)),
    ).rejects.toThrow(/check constraint/);
    await expect(
      as("content_publisher", null, () =>
        db.query(`insert into public.exercises (id, track_id, kind, title, summary, minutes) values ('Bad Id!', 'booking', 'drill', 't', 's', 5)`),
      ),
    ).rejects.toThrow(/check constraint/);
  });
});
