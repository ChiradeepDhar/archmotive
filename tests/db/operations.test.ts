// Operations bookkeeping (migration 0012): learners and visitors cannot reach it, and the backup
// gate that destructive maintenance relies on only opens after a recent verified restore.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs } from "./harness";

const USER = "22222222-2222-4222-8222-222222222222";
const SHA = "a".repeat(64);
let db: PGlite;

beforeAll(async () => {
  db = await migratedDb();
  await db.query("insert into auth.users (id) values ($1)", [USER]);
});
afterAll(async () => {
  await db?.close();
});

const gate = (window = "36 hours") => db.query<{ ok: boolean }>("select ops.backup_verified_within($1::interval) as ok", [window]).then((r) => r.rows[0].ok);

describe("operations schema", () => {
  it("is out of reach for visitors and learners", async () => {
    for (const [role, uid] of [["anon", null], ["authenticated", USER]] as const) {
      for (const sql of ["select * from ops.backup_verifications", "select * from ops.retention_runs", "select * from ops.limits", "select ops.backup_verified_within('1 day')"]) {
        await expect(runAs(db, role, uid, () => db.query(sql))).rejects.toThrow(/permission denied/);
      }
      await expect(runAs(db, role, uid, () => db.query(`insert into ops.backup_verifications (dump_sha256, dump_bytes, tables, status) values ('${SHA}', 1, '{}', 'verified')`))).rejects.toThrow(/permission denied/);
    }
  });

  it("opens the backup gate only for a recent verified restore", async () => {
    expect(await gate()).toBe(false);
    await db.query(`insert into ops.backup_verifications (dump_sha256, dump_bytes, tables, status, verified_at) values ($1, 10, '{}', 'failed', now())`, [SHA]);
    expect(await gate()).toBe(false);
    await db.query(`insert into ops.backup_verifications (dump_sha256, dump_bytes, tables, status, verified_at) values ($1, 10, '{}', 'verified', now() - interval '3 days')`, [SHA]);
    expect(await gate()).toBe(false);
    await db.query(`insert into ops.backup_verifications (dump_sha256, dump_bytes, tables, status, verified_at) values ($1, 10, '{"public.progress": 3}', 'verified', now() - interval '2 hours')`, [SHA]);
    expect(await gate()).toBe(true);
    expect(await gate("1 hour")).toBe(false);
  });

  it("rejects malformed verification records", async () => {
    await expect(db.query(`insert into ops.backup_verifications (dump_sha256, dump_bytes, tables, status) values ('nope', 1, '{}', 'verified')`)).rejects.toThrow(/check constraint/);
    await expect(db.query(`insert into ops.backup_verifications (dump_sha256, dump_bytes, tables, status) values ($1, 0, '{}', 'verified')`, [SHA])).rejects.toThrow(/check constraint/);
    await expect(db.query(`insert into ops.backup_verifications (dump_sha256, dump_bytes, tables, status) values ($1, 1, '[]', 'verified')`, [SHA])).rejects.toThrow(/check constraint/);
  });

  it("adds the permissions later stages use", async () => {
    const r = await db.query<{ v: string }>("select unnest(enum_range(null::public.app_permission))::text as v");
    expect(r.rows.map((x) => x.v)).toEqual(["analytics.read", "customers.read", "ops.manage"]);
  });
});
