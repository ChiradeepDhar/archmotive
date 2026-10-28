// Solutions on request, tested against real PostgreSQL. A reveal is recorded once, on the server,
// with whether the learner had already passed; browsers can read their own reveals but never write
// or erase one; answer keys still reach a browser only through reveal_solution().
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs, type Role } from "./harness";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const P = "33333333-3333-4333-8333-333333333333";
const KIT = "a".repeat(64);
const H = (c: string) => c.repeat(64);
const SOLUTION = { reference: { "src/reservations.js": "// reference answer" }, alternative: { "src/reservations.js": "// alternative answer" } };

let db: PGlite;
const as = <T>(role: Role, uid: string | null, fn: () => Promise<T>) => runAs(db, role, uid, fn);
type Reveal = { revision: number; editorial: string | null; reference: Record<string, string>; alternative: Record<string, string>; solvedBefore: boolean; revealedAt: string };
const reveal = (uid: string | null, id: string) =>
  as(uid ? "authenticated" : "anon", uid, async () => (await db.query<{ r: Reveal }>(`select public.reveal_solution($1) as r`, [id])).rows[0].r);

beforeAll(async () => {
  db = await migratedDb();
  await db.query(`insert into auth.users (id, email) values ($1, 'a@example.test'), ($2, 'b@example.test'), ($3, 'p@example.test')`, [A, B, P]);
  await db.query(`insert into public.entitlements (user_id, plan, source) values ($1, 'premium', 'pilot')`, [P]);
  const drills = Array.from({ length: 32 }, (_, i) => `drill:d${i}`);
  await as("content_publisher", null, async () => {
    await db.exec(`
      insert into public.concepts (id, title, summary) values ('invariants', 'Invariants', 'Rules kept under every input.');
      insert into public.tracks (id, title, summary, published) values ('booking', 'Booking', 'A growing service.', true);
      insert into public.content_modules (hash, kind, name, source) values ('${KIT}', 'kit', 'booking', 'exports.x = 1;');
    `);
    const rows: [string, boolean, boolean][] = [["ch1", false, true], ["drill:vip", true, true], ["drill:draft", false, false], ...drills.map((d) => [d, false, true] as [string, boolean, boolean])];
    for (const [i, [id, premium, published]] of rows.entries()) {
      const hash = H((i % 10).toString()).slice(0, 62) + String(i).padStart(2, "0");
      await db.query(
        `insert into public.exercises (id, track_id, kind, number, title, summary, concepts, minutes, premium, published, current_revision, current_hash, scenario_version)
         values ($1, 'booking', $2, $3, $1, 'An incident.', '{invariants}', 10, $4, $5, 1, $6, 1)`,
        [id, id === "ch1" ? "chapter" : "drill", id === "ch1" ? 1 : null, premium, published, hash],
      );
      await db.query(
        `insert into public.exercise_versions (exercise_id, revision, hash, scenario_version, judge_api, kit_hash, body, scenario_source)
         values ($1, 1, $2, 1, 1, $3, '{}', 'exports.scenario = {};')`,
        [id, hash, KIT],
      );
      await db.query(`insert into public.exercise_solutions (exercise_id, revision, files) values ($1, 1, $2)`, [id, JSON.stringify(SOLUTION)]);
    }
    await db.query(`update public.exercise_solutions set editorial = '## Approach' where exercise_id = 'ch1'`);
  });
  // B passed ch1 before looking; A never ran it.
  await as("authenticated", B, () =>
    db.query(
      `insert into public.runs (id, workspace_key, mission_id, scenario_id, scenario_version, seed, runner_version, verdict, run_status, passed, total, checks, created_at)
       values ('run_bpassed1', 'project', 'ch1', 'booking.ch1', 1, 7, 'qjs-sim-1.0', 'passed', 'completed', 3, 3, '[]', now())`,
    ),
  );
});

describe("revealing a solution", () => {
  it("returns the editorial and both approaches, and records an unsolved reveal", async () => {
    const r = await reveal(A, "ch1");
    expect(r).toMatchObject({ revision: 1, editorial: "## Approach", reference: SOLUTION.reference, alternative: SOLUTION.alternative, solvedBefore: false });
    const mine = await as("authenticated", A, () => db.query<{ exercise_id: string; solved_before: boolean }>(`select exercise_id, solved_before from public.solution_reveals`));
    expect(mine.rows).toEqual([{ exercise_id: "ch1", solved_before: false }]);
  });

  it("knows on the server when the learner had already passed", async () => {
    expect((await reveal(B, "ch1")).solvedBefore).toBe(true);
  });

  it("keeps the first reveal: passing later never turns it into a solved reveal", async () => {
    const first = await reveal(A, "ch1");
    await as("authenticated", A, () =>
      db.query(
        `insert into public.runs (id, workspace_key, mission_id, scenario_id, scenario_version, seed, runner_version, verdict, run_status, passed, total, checks, created_at)
         values ('run_apassed1', 'project', 'ch1', 'booking.ch1', 1, 7, 'qjs-sim-1.0', 'passed', 'completed', 3, 3, '[]', now())`,
      ),
    );
    const again = await reveal(A, "ch1");
    expect(again.solvedBefore).toBe(false);
    expect(again.revealedAt).toBe(first.revealedAt);
  });

  it("is refused to signed-out visitors", async () => {
    await expect(reveal(null, "ch1")).rejects.toThrow(/permission denied/);
  });

  it("is refused for drafts and unknown exercises", async () => {
    await expect(reveal(A, "drill:draft")).rejects.toThrow(/no such exercise/);
    await expect(reveal(A, "drill:nope")).rejects.toThrow(/no such exercise/);
  });

  it("needs Premium for a premium exercise", async () => {
    await expect(reveal(A, "drill:vip")).rejects.toThrow(/premium exercise/);
    expect((await reveal(P, "drill:vip")).reference).toEqual(SOLUTION.reference);
  });

  it("allows 30 new reveals a day, while looking again stays free", async () => {
    for (let i = 0; i < 29; i++) await reveal(B, `drill:d${i}`);
    await expect(reveal(B, "drill:d29")).rejects.toThrow(/daily reveal limit/);
    expect((await reveal(B, "drill:d0")).reference).toEqual(SOLUTION.reference);
  });
});

describe("reveals cannot be forged or erased from a browser", () => {
  it("learners see only their own reveals", async () => {
    const r = await as("authenticated", A, () => db.query<{ user_id: string }>(`select user_id from public.solution_reveals`));
    expect(new Set(r.rows.map((x) => x.user_id))).toEqual(new Set([A]));
  });

  it.each([
    ["insert", `insert into public.solution_reveals (exercise_id, revision, solved_before) values ('drill:d31', 1, true)`],
    ["update", `update public.solution_reveals set solved_before = true`],
    ["delete", `delete from public.solution_reveals`],
  ])("%s is refused", async (_label, sql) => {
    await expect(as("authenticated", A, () => db.query(sql))).rejects.toThrow(/permission denied/);
  });

  it("answer keys stay unreadable directly, editorial included", async () => {
    await expect(as("authenticated", A, () => db.query(`select editorial from public.exercise_solutions`))).rejects.toThrow(/permission denied/);
  });

  it("the publisher can update an editorial but not the answer files", async () => {
    await as("content_publisher", null, () => db.query(`update public.exercise_solutions set editorial = '## Approach, revised' where exercise_id = 'ch1'`));
    await expect(as("content_publisher", null, () => db.query(`update public.exercise_solutions set files = '{}' where exercise_id = 'ch1'`))).rejects.toThrow(/permission denied/);
    await expect(as("content_publisher", null, () => db.query(`select * from public.solution_reveals`))).rejects.toThrow(/permission denied/);
  });

  it("deleting the account removes its reveals", async () => {
    await as("authenticated", A, () => db.query(`select public.delete_current_user()`));
    const r = await db.query<{ n: number }>(`select count(*)::int as n from public.solution_reveals where user_id = $1`, [A]);
    expect(r.rows[0].n).toBe(0);
  });
});
