// Migration 0014: the Academy and labs are recorded as coarse route families, nothing finer.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs } from "./harness";

let db: PGlite;
const record = (visitor: string, page: string) =>
  runAs(db, "service_role", null, () => db.query<{ r: string }>("select public.analytics_record($1, $2, $3, true) as r", [visitor, page, crypto.randomUUID()])).then((r) => r.rows[0].r);

beforeAll(async () => {
  db = await migratedDb();
});
afterAll(async () => {
  await db?.close();
});

describe("analytics routes", () => {
  it("accepts the Academy and lab route families", async () => {
    expect(await record("a".repeat(64), "/system-design")).toBe("ok");
    expect(await record("b".repeat(64), "/lab/:lab")).toBe("ok");
    expect(await record("c".repeat(64), "/practice")).toBe("ok");
  });

  it("rejects specific lessons, labs and unknown pages", async () => {
    for (const page of ["/system-design/hld/ticket-booking", "/lab/harbour-duplicate-confirmations", "/analytics"]) {
      await expect(record("d".repeat(64), page)).rejects.toThrow(/Invalid analytics event/);
    }
    await expect(db.query("insert into public.analytics_daily (day, visitor_hash, page, views) values (current_date, $1, '/lab/x', 1)", ["e".repeat(64)])).rejects.toThrow(/analytics_daily_page_check/);
  });
});
