import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs } from "./harness";
const A = "11111111-1111-4111-8111-111111111111",
  B = "22222222-2222-4222-8222-222222222222";
let db: PGlite;
beforeAll(async () => {
  db = await migratedDb();
  await db.query("insert into auth.users(id) values ($1),($2)", [A, B]);
});
afterAll(async () => {
  await db?.close();
});
describe("academy workspace RLS", () => {
  it("accepts bounded academy keys under the existing owner policy", async () => {
    await runAs(db, "authenticated", A, () =>
      db.query(
        "insert into public.workspaces(key,files,seed,updated_at) values ('academy:lesson-url-shortener','{}',1,now())",
      ),
    );
    expect(
      (
        await runAs(db, "authenticated", A, () =>
          db.query("select key from public.workspaces"),
        )
      ).rows,
    ).toEqual([{ key: "academy:lesson-url-shortener" }]);
  });
  it("keeps notes and diagrams unreadable to another account or anonymous visitors", async () => {
    expect(
      (
        await runAs(db, "authenticated", B, () =>
          db.query("select key from public.workspaces"),
        )
      ).rows,
    ).toEqual([]);
    await expect(
      runAs(db, "anon", null, () =>
        db.query("select * from public.workspaces"),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      runAs(db, "authenticated", B, () =>
        db.query(
          "insert into public.workspaces(user_id,key,files,seed,updated_at) values ($1,'academy:playground','{}',1,now())",
          [A],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });
  it("retains key validation and size limits", async () => {
    await expect(
      runAs(db, "authenticated", A, () =>
        db.query(
          "insert into public.workspaces(key,files,seed,updated_at) values ('academy:Bad/Key','{}',1,now())",
        ),
      ),
    ).rejects.toThrow(/workspaces_key_check/);
    await expect(
      runAs(db, "authenticated", A, () =>
        db.query(
          "insert into public.workspaces(key,files,seed,updated_at) values ('academy:too-large',$1,1,now())",
          [JSON.stringify({ x: "x".repeat(270000) })],
        ),
      ),
    ).rejects.toThrow(/check constraint/);
  });
});
