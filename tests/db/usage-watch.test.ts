// The usage watch's SQL runs nightly against production, so it must run on the real schema, read
// nothing but sizes and counts, and leave the database untouched (scripts/ops/usage.sql).
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs } from "./harness";
import { assess, type Snapshot } from "../../scripts/ops/usage-report.mjs";

const SQL = readFileSync(new URL("../../scripts/ops/usage.sql", import.meta.url), "utf8");
const U1 = "11111111-1111-4111-8111-111111111111";
let db: PGlite;

async function snapshot(): Promise<Snapshot> {
  const results = await db.exec(SQL);
  const row = results.find((r) => r.rows.length)?.rows[0] as { json_build_object: Snapshot };
  return row.json_build_object;
}

beforeAll(async () => {
  db = await migratedDb();
  await db.query("insert into auth.users (id, email) values ($1, 'learner@example.test')", [U1]);
  await runAs(db, "authenticated", U1, () =>
    db.query("insert into public.workspaces (user_id, key, files, seed, updated_at) values ($1, 'project', $2, 1, now())", [U1, { "src/app.ts": "export const x = 1;\n".repeat(50) }]),
  );
  await runAs(db, "service_role", null, () => db.query("select public.analytics_record($1, '/', gen_random_uuid(), true)", ["a".repeat(64)]));
});

describe("usage snapshot", () => {
  it("reports sizes and counts from the migrated schema", async () => {
    const s = await snapshot();
    expect(Object.keys(s).sort()).toEqual(["account_budget_bytes", "accounts", "analytics", "database_bytes", "largest_tables", "learners", "measured_at"]);
    expect(s.database_bytes).toBeGreaterThan(1e6);
    expect(s.learners).toBe(1);
    expect(s.accounts.measured).toBe(1);
    expect(s.accounts.largest_bytes).toBeGreaterThan(500);
    expect(s.account_budget_bytes).toBe(8 * 1024 * 1024);
    expect(s.analytics.today_events).toBe(1);
    expect(s.analytics.month_events).toBe(1);
    expect(s.largest_tables.length).toBeGreaterThan(0);
    // The caps in force: from ops.limits once migration 0016 is applied, else the 0008 constants.
    const cap = await db.query<{ v: number }>("select coalesce((select value from ops.limits where name = 'analytics_events_daily'), 50000)::int as v");
    expect(s.analytics.events_cap).toBe(cap.rows[0].v);
    expect(assess(s).level).toBe("ok");
  });

  it("carries no email addresses, names or learner content", async () => {
    const text = JSON.stringify(await snapshot());
    expect(text).not.toContain("example.test");
    expect(text).not.toContain("export const");
  });

  it("runs read-only", async () => {
    await expect(db.exec(SQL.replace("select json_build_object(", "insert into ops.limits (name, value) values ('x', 1); select json_build_object("))).rejects.toThrow(/read-only transaction/);
    await db.exec("rollback");
  });
});
