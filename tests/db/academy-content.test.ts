// Protected Academy content (migration 0013): bodies are readable only by signed-in learners,
// only for the current or a recently retired release; the publisher can add and activate but not
// delete or rewrite; a release missing any asset is never activated; stored bodies match their hash.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs } from "./harness";

const USER = "22222222-2222-4222-8222-222222222222";
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const LESSON = JSON.stringify({ slug: "ticket-booking", title: "Design a ticket booking system", sections: ["…the full lesson…"] });
const LESSON2 = JSON.stringify({ slug: "ticket-booking", title: "Design a ticket booking system", sections: ["…revised…"] });
const rev = (n: number) => String(n).repeat(64).slice(0, 64);

let db: PGlite;
const asPublisher = <T>(fn: () => Promise<T>) => runAs(db, "content_publisher", null, fn);
const read = (role: "anon" | "authenticated", uid: string | null, hash: string) =>
  runAs(db, role, uid, () => db.query<{ b: string }>("select public.academy_asset($1) as b", [hash])).then((r) => r.rows[0].b);
const addAsset = (body: string, kind = "lesson") =>
  asPublisher(() => db.query("insert into public.academy_assets (sha256, kind, body, bytes) values ($1, $2, $3, $4) on conflict do nothing", [sha(body), kind, body, Buffer.byteLength(body)]));
const addRelease = (revision: string, hashes: string[]) =>
  asPublisher(() => db.query("insert into public.academy_releases (revision, catalog, asset_hashes) values ($1, '{\"schemaVersion\":1}', $2)", [revision, hashes]));
const activate = (revision: string) => asPublisher(() => db.query("select public.academy_activate_release($1)", [revision]));

beforeAll(async () => {
  db = await migratedDb();
  await db.query("insert into auth.users (id) values ($1)", [USER]);
});
afterAll(async () => {
  await db?.close();
});

describe("protected academy content", () => {
  it("never activates a release with missing assets", async () => {
    await addRelease(rev(1), [sha(LESSON)]);
    await expect(activate(rev(1))).rejects.toThrow(/missing 1 stored asset/);
    await addAsset(LESSON);
    await activate(rev(1));
    await activate(rev(1)); // idempotent
    const r = await db.query<{ revision: string }>("select revision from public.academy_releases where activated_at is not null and retired_at is null");
    expect(r.rows.map((x) => x.revision)).toEqual([rev(1)]);
  });

  it("serves bodies to signed-in learners only", async () => {
    expect(await read("authenticated", USER, sha(LESSON))).toBe(LESSON);
    await expect(read("anon", null, sha(LESSON))).rejects.toThrow(/permission denied/);
    await expect(read("authenticated", null, sha(LESSON))).rejects.toThrow(/Sign in/);
    await expect(read("authenticated", USER, "f".repeat(64))).rejects.toThrow(/unknown academy content/);
    await expect(read("authenticated", USER, "not-a-hash")).rejects.toThrow(/unknown academy content/);
  });

  it("keeps the tables out of reach of visitors and learners", async () => {
    for (const [role, uid] of [["anon", null], ["authenticated", USER]] as const) {
      await expect(runAs(db, role, uid, () => db.query("select * from public.academy_assets"))).rejects.toThrow(/permission denied/);
      await expect(runAs(db, role, uid, () => db.query("select * from public.academy_releases"))).rejects.toThrow(/permission denied/);
      await expect(runAs(db, role, uid, () => db.query("select public.academy_activate_release($1)", [rev(1)]))).rejects.toThrow(/permission denied/);
    }
  });

  it("lets the publisher add and activate, but not rewrite, delete or self-activate", async () => {
    await expect(asPublisher(() => db.query("update public.academy_assets set body = 'x'"))).rejects.toThrow(/permission denied/);
    await expect(asPublisher(() => db.query("delete from public.academy_assets"))).rejects.toThrow(/permission denied/);
    await expect(asPublisher(() => db.query("delete from public.academy_releases"))).rejects.toThrow(/permission denied/);
    await expect(asPublisher(() => db.query("update public.academy_releases set activated_at = now()"))).rejects.toThrow(/permission denied/);
    await expect(
      asPublisher(() => db.query("insert into public.academy_releases (revision, catalog, asset_hashes, activated_at) values ($1, '{}', $2, now())", [rev(9), [sha(LESSON)]])),
    ).rejects.toThrow(/row-level security/);
  });

  it("stores only bodies that match their hash and size", async () => {
    await expect(asPublisher(() => db.query("insert into public.academy_assets (sha256, kind, body, bytes) values ($1, 'lesson', 'tampered', 8)", [sha("original")]))).rejects.toThrow(/academy_assets_hash_matches/);
    await expect(asPublisher(() => db.query("insert into public.academy_assets (sha256, kind, body, bytes) values ($1, 'lesson', 'abc', 99)", [sha("abc")]))).rejects.toThrow(/academy_assets_bytes_match/);
  });

  it("keeps a retired release readable for 30 days, then stops; rollback re-activates it", async () => {
    await addAsset(LESSON2);
    await addRelease(rev(2), [sha(LESSON2)]);
    await activate(rev(2));
    // Both the new and the just-retired release are readable (open tabs keep working).
    expect(await read("authenticated", USER, sha(LESSON2))).toBe(LESSON2);
    expect(await read("authenticated", USER, sha(LESSON))).toBe(LESSON);
    // 31 days later the old body is gone from the reader.
    await db.query("update public.academy_releases set retired_at = now() - interval '31 days' where revision = $1", [rev(1)]);
    await expect(read("authenticated", USER, sha(LESSON))).rejects.toThrow(/unknown academy content/);
    // Rolling back to release 1 makes it current again and retires release 2.
    await activate(rev(1));
    expect(await read("authenticated", USER, sha(LESSON))).toBe(LESSON);
    const cur = await db.query<{ revision: string }>("select revision from public.academy_releases where activated_at is not null and retired_at is null");
    expect(cur.rows.map((x) => x.revision)).toEqual([rev(1)]);
  });
});
