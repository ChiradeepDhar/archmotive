// Repository labs, tested against real PostgreSQL: the catalog and starting repositories are public
// like other published content, answer keys are not, lab workspaces sync like drills, and
// submissions are a record only their owner can add to or read.
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { DELETED } from "@/engine/lab/paths";
import { migratedDb, runAs, type Role } from "./harness";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const REPO = "b".repeat(64);
const LAB = "lab:harbour-duplicate-confirmations";
const SHA = "c".repeat(64);

let db: PGlite;
const as = <T>(role: Role, uid: string | null, fn: () => Promise<T>) => runAs(db, role, uid, fn);
const submit = (uid: string, verdict: string, owner = uid) =>
  as("authenticated", uid, () =>
    db.query(
      `insert into public.lab_submissions (id, user_id, lab_id, revision, patch, patch_sha256, verdict, criteria, writeup, active_ms, runtime_version)
       values ($1, $2, $3, 1, 'diff --git a/x b/x', $4, $5, '[]', '{"rootCause":"the handler is not idempotent"}', 1200000, 'lab-1')`,
      [`sub_${Math.random().toString(36).slice(2, 10)}`, owner, LAB, SHA, verdict],
    ),
  );

beforeAll(async () => {
  db = await migratedDb();
  await db.query(`insert into auth.users (id, email) values ($1, 'a@example.test'), ($2, 'b@example.test')`, [A, B]);
  await as("content_publisher", null, async () => {
    await db.exec(`
      insert into public.tracks (id, title, summary, published) values ('labs', 'Repository labs', 'Incidents in real repositories.', true);
      insert into public.content_modules (hash, kind, name, source) values ('${REPO}', 'repo', 'harbour-bookings-duplicate-confirm', '{"package.json":"{}"}');
      insert into public.exercises (id, track_id, kind, title, summary, concepts, minutes, level, premium, published, current_revision, current_hash, scenario_id, scenario_version)
      values ('${LAB}', 'labs', 'lab', 'Two confirmations, one booking', 'Customers get two confirmations.', '{}', 40, 'sde1', false, true, 1, '${SHA}', 'harbour.duplicate-confirmations', 1);
      insert into public.exercise_versions (exercise_id, revision, hash, scenario_version, judge_api, kit_hash, body, scenario_source)
      values ('${LAB}', 1, '${SHA}', 1, 1, '${REPO}', '{"title":"Two confirmations, one booking"}', 'module.exports = {};');
      insert into public.exercise_solutions (exercise_id, revision, files, editorial)
      values ('${LAB}', 1, '{"reference":{"src/services/confirmation.ts":"// fixed"},"alternative":{}}', '## Root cause');
    `);
  });
});

describe("lab content", () => {
  it("is listed for anyone; its body and starting repository open for a signed-in learner", async () => {
    const listed = await as("anon", null, () => db.query<{ kind: string; level: string }>(`select kind, level from public.exercises where id = $1`, [LAB]));
    expect(listed.rows).toEqual([{ kind: "lab", level: "sde1" }]);
    await expect(as("anon", null, () => db.query(`select source from public.content_modules where kind = 'repo'`))).resolves.toMatchObject({ rows: [] });
    await db.query(`insert into auth.users (id, email) values ('99999999-9999-4999-8999-999999999999', 'lab@example.test') on conflict do nothing`);
    const opened = await as("authenticated", "99999999-9999-4999-8999-999999999999", () =>
      db.query<{ b: { body: unknown; kit_hash: string } }>(`select public.exercise_body($1, 1) as b`, [LAB]),
    );
    expect(opened.rows[0].b.body).toEqual({ title: "Two confirmations, one booking" });
    const source = await as("authenticated", "99999999-9999-4999-8999-999999999999", () =>
      db.query<{ s: string }>(`select public.content_module($1) as s`, [opened.rows[0].b.kit_hash]),
    );
    expect(source.rows[0].s).toBe('{"package.json":"{}"}');
  });

  it("keeps the reference fix unreadable", async () => {
    await expect(as("anon", null, () => db.query(`select * from public.exercise_solutions`))).rejects.toThrow(/permission denied/);
  });

  it("refuses a lab without a level and an unknown module kind", async () => {
    await expect(
      as("content_publisher", null, () =>
        db.query(`insert into public.exercises (id, track_id, kind, title, summary, minutes, published) values ('lab:no-level', 'labs', 'lab', 'x', 'x', 10, false)`),
      ),
    ).rejects.toThrow(/exercises_lab_level/);
    await expect(
      as("content_publisher", null, () => db.query(`insert into public.content_modules (hash, kind, name, source) values ('${"d".repeat(64)}', 'image', 'x', 'x')`)),
    ).rejects.toThrow(/content_modules_kind_check/);
  });
});

describe("lab workspaces", () => {
  it("sync under a lab key, and other keys are still refused", async () => {
    await as("authenticated", A, async () => {
      await db.query(`insert into public.workspaces (key, files, seed, updated_at) values ($1, '{"src/services/confirmation.ts":"// mine"}', 1, now())`, [LAB]);
      await db.query(`insert into public.checkpoints (id, workspace_key, label, files, created_at) values ('cp_lab0001', $1, 'Before using the solution', '{}', now())`, [LAB]);
    });
    await expect(as("authenticated", A, () => db.query(`insert into public.workspaces (key, files, seed, updated_at) values ('lab:Bad Key', '{}', 1, now())`))).rejects.toThrow(/workspaces_key_check/);
  });

  it("keep the marker for a deleted starting file", async () => {
    const files = { "src/services/confirmation.ts": DELETED, "tests/regressions/fix.test.ts": "// mine" };
    await as("authenticated", A, () => db.query(`update public.workspaces set files = $2 where key = $1`, [LAB, JSON.stringify(files)]));
    const r = await as("authenticated", A, () => db.query<{ files: Record<string, string> }>(`select files from public.workspaces where key = $1`, [LAB]));
    expect(r.rows[0].files).toEqual(files);
  });
});

describe("lab submissions", () => {
  it("the owner can record and read their submissions", async () => {
    await submit(A, "failed");
    await submit(A, "passed");
    const mine = await as("authenticated", A, () => db.query<{ verdict: string }>(`select verdict from public.lab_submissions order by created_at`));
    expect(mine.rows.map((r) => r.verdict).sort()).toEqual(["failed", "passed"]);
  });

  it("nobody else can read them", async () => {
    expect((await as("authenticated", B, () => db.query(`select * from public.lab_submissions`))).rows).toEqual([]);
    await expect(as("anon", null, () => db.query(`select * from public.lab_submissions`))).rejects.toThrow(/permission denied/);
    await expect(as("content_publisher", null, () => db.query(`select * from public.lab_submissions`))).rejects.toThrow(/permission denied/);
  });

  it("cannot be recorded for someone else, changed or removed", async () => {
    await expect(submit(B, "passed", A)).rejects.toThrow(/row-level security/);
    await expect(as("authenticated", A, () => db.query(`update public.lab_submissions set verdict = 'passed'`))).rejects.toThrow(/permission denied/);
    await expect(as("authenticated", A, () => db.query(`delete from public.lab_submissions`))).rejects.toThrow(/permission denied/);
  });

  it("rejects a malformed patch hash or verdict", async () => {
    await expect(
      as("authenticated", A, () =>
        db.query(
          `insert into public.lab_submissions (id, lab_id, revision, patch, patch_sha256, verdict, criteria, writeup, active_ms, runtime_version)
           values ('sub_bad00001', $1, 1, '', 'nope', 'passed', '[]', '{}', 0, 'lab-1')`,
          [LAB],
        ),
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("a passing submission makes a later solution reveal free", async () => {
    const r = await as("authenticated", A, () => db.query<{ r: { solvedBefore: boolean; reference: Record<string, string> } }>(`select public.reveal_solution($1) as r`, [LAB]));
    expect(r.rows[0].r).toMatchObject({ solvedBefore: true, reference: { "src/services/confirmation.ts": "// fixed" } });
    const other = await as("authenticated", B, () => db.query<{ r: { solvedBefore: boolean } }>(`select public.reveal_solution($1) as r`, [LAB]));
    expect(other.rows[0].r.solvedBefore).toBe(false);
  });
});
