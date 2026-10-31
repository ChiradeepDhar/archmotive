// Customer administration (migration 0017), against real PostgreSQL: existing accounts get a profile
// without any id changing; touch_profile is idempotent and throttled; only the admin can list or read
// customers; pages are stable; every lookup is audited without storing the search text.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs } from "./harness";

const ADMIN = "11111111-1111-4111-8111-111111111111";
const ANN = "22222222-2222-4222-8222-222222222222";
const BOB = "33333333-3333-4333-8333-333333333333";
const NEW = "44444444-4444-4444-8444-444444444444";
let db: PGlite;
type Row = { id: string; email: string; joined: string; providers: string[]; premium: boolean; xp: number; solved: number; storage_bytes: number };
const list = (uid: string, query: string | null = null, after: Row | null = null, limit = 25) =>
  runAs(db, "authenticated", uid, () =>
    db.query<{ r: Row[] }>("select public.admin_customers($1, $2, $3, $4) as r", [query, after?.joined ?? null, after?.id ?? null, limit]),
  ).then((r) => r.rows[0].r);

beforeAll(async () => {
  // Accounts that exist before the migration: their profiles are backfilled.
  db = await migratedDb("0016_retention.sql");
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, created_at, last_sign_in_at) values
      ($1, 'owner@example.test', '{"providers":["github"]}', '{"full_name":"The Owner"}', now() - interval '30 days', now()),
      ($2, 'ann@example.test', '{"providers":["google","github"]}', '{"name":"Ann"}', now() - interval '20 days', now() - interval '1 day'),
      ($3, 'bob@example.test', '{"providers":["google"]}', '{}', now() - interval '10 days', null)`,
    [ADMIN, ANN, BOB],
  );
  const migrations = new URL("../../supabase/migrations/", import.meta.url);
  const { readdirSync, readFileSync } = await import("node:fs");
  for (const f of readdirSync(migrations).filter((n) => n.endsWith(".sql") && n > "0016_retention.sql").sort()) await db.exec(readFileSync(new URL(f, migrations), "utf8"));
  await db.query("insert into public.user_roles values ($1, 'admin')", [ADMIN]);
  await db.query("insert into public.entitlements (user_id, plan, source) values ($1, 'premium', 'pilot')", [ANN]);
  await runAs(db, "authenticated", ANN, () => db.query(`insert into public.progress (data, updated_at) values ('{"xp": 120}', now())`));
});
afterAll(async () => {
  await db?.close();
});

describe("profiles", () => {
  it("are backfilled for existing accounts with their ids unchanged", async () => {
    const r = await db.query<{ user_id: string; display_name: string | null }>("select user_id, display_name from public.profiles order by user_id");
    expect(r.rows).toEqual([
      { user_id: ADMIN, display_name: "The Owner" },
      { user_id: ANN, display_name: "Ann" },
      { user_id: BOB, display_name: null },
    ]);
  });

  it("are created by touch_profile for new accounts, idempotently and at most every five minutes", async () => {
    await db.query("insert into auth.users (id, email) values ($1, 'new@example.test')", [NEW]);
    for (let i = 0; i < 3; i++) await runAs(db, "authenticated", NEW, () => db.query("select public.touch_profile()"));
    const first = await db.query<{ last_active_at: Date }>("select last_active_at from public.profiles where user_id = $1", [NEW]);
    expect(first.rows).toHaveLength(1);
    await db.query("update public.profiles set last_active_at = now() - interval '10 minutes' where user_id = $1", [NEW]);
    await runAs(db, "authenticated", NEW, () => db.query("select public.touch_profile()"));
    const later = await db.query<{ recent: boolean }>("select last_active_at > now() - interval '1 minute' as recent from public.profiles where user_id = $1", [NEW]);
    expect(later.rows[0].recent).toBe(true);
    await expect(runAs(db, "anon", null, () => db.query("select public.touch_profile()"))).rejects.toThrow(/permission denied/);
  });

  it("are private to their owner and cannot be edited directly", async () => {
    const mine = await runAs(db, "authenticated", ANN, () => db.query("select user_id from public.profiles"));
    expect(mine.rows).toEqual([{ user_id: ANN }]);
    await expect(runAs(db, "authenticated", ANN, () => db.query("update public.profiles set display_name = 'x'"))).rejects.toThrow(/permission denied/);
  });
});

describe("customer read model", () => {
  it("is refused to learners and visitors, and customers.read cannot be granted to a learner", async () => {
    await expect(list(ANN)).rejects.toThrow(/Not permitted/);
    await expect(runAs(db, "authenticated", ANN, () => db.query("select public.admin_customer($1)", [BOB]))).rejects.toThrow(/Not permitted/);
    await expect(runAs(db, "anon", null, () => db.query("select public.admin_customers()"))).rejects.toThrow(/permission denied/);
    await expect(db.query("insert into public.role_permissions values ('learner', 'customers.read')")).rejects.toThrow(/customers_requires_admin/);
  });

  it("lists customers for the admin, newest first, in stable pages, with search", async () => {
    const all = await list(ADMIN);
    expect(all.map((r) => r.email)).toEqual(["new@example.test", "bob@example.test", "ann@example.test", "owner@example.test"]);
    const ann = all.find((r) => r.id === ANN)!;
    expect(ann).toMatchObject({ providers: ["google", "github"], premium: true, xp: 120 });
    const page1 = await list(ADMIN, null, null, 2);
    const page2 = await list(ADMIN, null, page1[1], 2);
    expect([...page1, ...page2].map((r) => r.id)).toEqual(all.map((r) => r.id));
    expect((await list(ADMIN, "ANN@")).map((r) => r.email)).toEqual(["ann@example.test"]);
  });

  it("reads one customer, and audits every lookup without the search text", async () => {
    const r = await runAs(db, "authenticated", ADMIN, () => db.query<{ c: Record<string, unknown> }>("select public.admin_customer($1) as c", [ANN]));
    expect(r.rows[0].c).toMatchObject({ email: "ann@example.test", role: "learner", xp: 120, entitlement: { plan: "premium" } });
    const audit = await db.query<{ action: string; detail: Record<string, unknown> }>("select action, detail from public.admin_audit_log order by id");
    expect(audit.rows.map((a) => a.action)).toContain("customers.read");
    expect(JSON.stringify(audit.rows)).not.toContain("ANN@");
    expect(audit.rows.find((a) => a.action === "customers.read")?.detail).toEqual({ customer: ANN });
    await expect(runAs(db, "authenticated", ADMIN, () => db.query("select * from public.admin_audit_log"))).rejects.toThrow(/permission denied/);
  });
});
