// Row-level security, tested against real PostgreSQL (PGlite) with Supabase's roles,
// default privileges and auth.uid() reproduced. Every attack here must fail.
import { readFileSync, readdirSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

let db: PGlite;

// Mirrors what Supabase provides before any project migration runs.
const SUPABASE_BASELINE = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`;

async function as<T>(role: "anon" | "authenticated", uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]);
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

const files = JSON.stringify({ "src/reservations.js": "export function reserve() {}" });
const now = "2026-10-27T10:00:00Z";

async function seedWorkspace(uid: string) {
  await as("authenticated", uid, () =>
    db.query(`insert into public.workspaces (user_id, key, files, seed, updated_at) values ($1, 'project', $2, 1, $3)`, [uid, files, now]),
  );
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_BASELINE);
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(new URL(f, dir), "utf8"));
  }
  await db.query(`insert into auth.users (id, email) values ($1, 'a@example.test'), ($2, 'b@example.test')`, [A, B]);
  await seedWorkspace(A);
  await seedWorkspace(B);
  await as("authenticated", A, async () => {
    await db.query(
      `insert into public.checkpoints (id, user_id, workspace_key, label, files, created_at) values ('cp_aaaaaaa1', $1, 'project', 'A checkpoint', $2, $3)`,
      [A, files, now],
    );
    await db.query(
      `insert into public.runs (id, user_id, workspace_key, mission_id, scenario_id, scenario_version, seed, runner_version, verdict, run_status, passed, total, checks, created_at)
       values ('run_aaaaaaa1', $1, 'project', 'ch1', 'booking.ch1', 1, 1, 'qjs-sim-1.0', 'failed', 'completed', 2, 6, '[]', $2)`,
      [A, now],
    );
    await db.query(`insert into public.progress (user_id, data, updated_at) values ($1, '{"xp":110}', $2)`, [A, now]);
  });
});

const TABLES = ["workspaces", "checkpoints", "runs", "progress"] as const;

describe("row-level security: one user cannot reach another user's data", () => {
  it.each(TABLES)("%s: B sees none of A's rows", async (t) => {
    const rows = await as("authenticated", B, () => db.query<{ user_id: string }>(`select user_id from public.${t}`));
    expect(rows.rows.every((r) => r.user_id === B)).toBe(true);
  });

  it("A sees exactly their own rows", async () => {
    const rows = await as("authenticated", A, () => db.query<{ user_id: string }>(`select user_id from public.workspaces`));
    expect(rows.rows).toEqual([{ user_id: A }]);
  });

  it("B cannot update A's workspace (0 rows affected) and A's code is unchanged", async () => {
    const res = await as("authenticated", B, () =>
      db.query(`update public.workspaces set files = '{"x":"pwned"}' where user_id = $1`, [A]),
    );
    expect(res.affectedRows ?? 0).toBe(0);
    const own = await as("authenticated", A, () => db.query<{ files: unknown }>(`select files from public.workspaces where key = 'project'`));
    expect(own.rows[0].files).toEqual(JSON.parse(files));
  });

  it("B cannot move their own row to A's account", async () => {
    await expect(
      as("authenticated", B, () => db.query(`update public.workspaces set user_id = $1 where user_id = $2`, [A, B])),
    ).rejects.toThrow(/row-level security/);
  });

  it.each(TABLES)("%s: B cannot insert a row owned by A", async (t) => {
    const sql: Record<(typeof TABLES)[number], string> = {
      workspaces: `insert into public.workspaces (user_id, key, files, seed, updated_at) values ($1, 'drill:x', '{}', 1, now())`,
      checkpoints: `insert into public.checkpoints (id, user_id, workspace_key, label, files, created_at) values ('cp_bbbbbbb9', $1, 'project', 'x', '{}', now())`,
      runs: `insert into public.runs (id, user_id, workspace_key, mission_id, scenario_id, scenario_version, seed, runner_version, verdict, run_status, passed, total, checks, created_at) values ('run_bbbbbbb9', $1, 'project', 'ch1', 's', 1, 1, 'v', 'passed', 'completed', 1, 1, '[]', now())`,
      progress: `insert into public.progress (user_id, data, updated_at) values ($1, '{}', now())`,
    };
    await expect(as("authenticated", B, () => db.query(sql[t], [A]))).rejects.toThrow(/row-level security|duplicate key/);
  });

  it.each(["workspaces", "checkpoints", "runs"] as const)("%s: B cannot delete A's rows", async (t) => {
    await as("authenticated", B, () => db.query(`delete from public.${t} where user_id = $1`, [A]));
    const left = await as("authenticated", A, () => db.query(`select 1 from public.${t}`));
    expect(left.rows.length).toBeGreaterThan(0);
  });

  it("checkpoints and runs are immutable: no one can update them", async () => {
    await expect(as("authenticated", A, () => db.query(`update public.checkpoints set label = 'changed'`))).rejects.toThrow(/permission denied/);
    await expect(as("authenticated", A, () => db.query(`update public.runs set passed = 6`))).rejects.toThrow(/permission denied/);
  });

  it("TRUNCATE is not granted, so it cannot bypass row-level security", async () => {
    await expect(as("authenticated", B, () => db.query(`truncate public.workspaces`))).rejects.toThrow(/permission denied/);
  });
});

describe("signed-out visitors (anon) have no access", () => {
  it.each(TABLES)("%s: anon cannot read", async (t) => {
    await expect(as("anon", null, () => db.query(`select * from public.${t}`))).rejects.toThrow(/permission denied/);
  });

  it("anon cannot write", async () => {
    await expect(
      as("anon", null, () => db.query(`insert into public.progress (user_id, data, updated_at) values ($1, '{}', now())`, [A])),
    ).rejects.toThrow(/permission denied/);
  });

  it("anon cannot delete accounts", async () => {
    await expect(as("anon", null, () => db.query(`select public.delete_current_user()`))).rejects.toThrow(/permission denied/);
  });
});

describe("limits protect the free tier", () => {
  it("rejects an oversized workspace", async () => {
    const big = JSON.stringify({ "src/big.js": "x".repeat(300_000) });
    await expect(
      as("authenticated", A, () => db.query(`update public.workspaces set files = $1 where key = 'project'`, [big])),
    ).rejects.toThrow(/check constraint/);
  });

  it("rejects malformed keys and ids", async () => {
    await expect(
      as("authenticated", A, () => db.query(`insert into public.workspaces (user_id, key, files, seed, updated_at) values ($1, '../etc', '{}', 1, now())`, [A])),
    ).rejects.toThrow(/check constraint/);
  });

  it("keeps only the newest 50 runs per workspace", async () => {
    await as("authenticated", A, async () => {
      for (let i = 0; i < 60; i++) {
        await db.query(
          `insert into public.runs (id, user_id, workspace_key, mission_id, scenario_id, scenario_version, seed, runner_version, verdict, run_status, passed, total, checks, created_at)
           values ($1, $2, 'drill:webhook-storm', 'drill:webhook-storm', 's', 1, 1, 'v', 'passed', 'completed', 1, 1, '[]', $3)`,
          [`run_prune${String(i).padStart(3, "0")}`, A, new Date(Date.UTC(2026, 9, 1, 0, i)).toISOString()],
        );
      }
    });
    const rows = await as("authenticated", A, () =>
      db.query<{ id: string }>(`select id from public.runs where workspace_key = 'drill:webhook-storm' order by created_at`),
    );
    expect(rows.rows).toHaveLength(50);
    expect(rows.rows[0].id).toBe("run_prune010");
  });
});

describe("account deletion", () => {
  it("deletes only the caller's account and all of its data", async () => {
    await as("authenticated", B, () => db.query(`select public.delete_current_user()`));
    const users = await db.query<{ id: string }>(`select id from auth.users order by id`);
    expect(users.rows.map((r) => r.id)).toEqual([A]);
    const bRows = await db.query(`select 1 from public.workspaces where user_id = $1`, [B]);
    expect(bRows.rows).toHaveLength(0);
    const aRows = await db.query(`select 1 from public.workspaces where user_id = $1`, [A]);
    expect(aRows.rows).toHaveLength(1);
  });
});
