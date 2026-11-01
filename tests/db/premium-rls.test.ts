// Premium entitlements and AI spending caps, tested against real PostgreSQL. A learner can never
// grant themselves premium, see another learner's usage, or call the cost functions directly; the
// caps hold however requests arrive.
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb, runAs, type Role } from "./harness";

const PREMIUM = "33333333-3333-4333-8333-333333333333";
const FREE = "44444444-4444-4444-8444-444444444444";
const EXPIRED = "55555555-5555-4555-8555-555555555555";
const KIT = "a".repeat(64);

let db: PGlite;
const as = <T>(role: Role, uid: string | null, fn: () => Promise<T>) => runAs(db, role, uid, fn);

/** Calls ai_reserve as the coach does: 2 requests/day, 3/month, $1/day, 0 ms between requests. */
const reserve = (user: string, microusd = 100_000, interval = 0) =>
  as("service_role", null, () => db.query<{ r: string }>(`select public.ai_reserve($1, $2, 2, 3, 1000000, $3) as r`, [user, microusd, interval])).then((x) => x.rows[0].r);

beforeAll(async () => {
  db = await migratedDb();
  await db.query(`insert into auth.users (id) values ($1), ($2), ($3)`, [PREMIUM, FREE, EXPIRED]);
  await db.exec(`
    insert into public.entitlements (user_id, plan, source, valid_until) values
      ('${PREMIUM}', 'premium', 'pilot', null),
      ('${EXPIRED}', 'premium', 'manual', now() - interval '1 day');
    insert into public.tracks (id, title, summary, published) values ('booking', 'Booking', 'A service.', true);
    insert into public.content_modules (hash, kind, name, source) values ('${KIT}', 'kit', 'booking', 'x');
    insert into public.exercises (id, track_id, kind, title, summary, minutes, premium, published, current_revision)
      values ('drill:vip', 'booking', 'drill', 'VIP', 'Premium only.', 10, true, true, 1);
    insert into public.exercise_versions (exercise_id, revision, hash, scenario_version, judge_api, kit_hash, body, scenario_source)
      values ('drill:vip', 1, '${"b".repeat(64)}', 1, 1, '${KIT}', '{"title":"VIP"}', 'x');
  `);
});

describe("entitlements", () => {
  it("has_premium is true only for an active entitlement", async () => {
    const check = (uid: string) => as("authenticated", uid, () => db.query<{ p: boolean }>(`select public.has_premium() as p`)).then((r) => r.rows[0].p);
    expect(await check(PREMIUM)).toBe(true);
    expect(await check(FREE)).toBe(false);
    expect(await check(EXPIRED)).toBe(false);
  });

  it("has_premium runs with the caller's rights, and visitors cannot call it", async () => {
    const r = await db.query<{ definer: boolean }>(`select prosecdef as definer from pg_proc where proname = 'has_premium'`);
    expect(r.rows).toEqual([{ definer: false }]);
    await expect(as("anon", null, () => db.query(`select public.has_premium()`))).rejects.toThrow(/permission denied/);
  });

  it("visitors cannot open exercise bodies at all (0020: only through exercise_body, signed in)", async () => {
    await expect(as("anon", null, () => db.query(`select 1 from public.exercise_versions where exercise_id = 'drill:vip'`))).rejects.toThrow(/permission denied/);
    await expect(as("anon", null, () => db.query(`select public.exercise_body('drill:vip', 1)`))).rejects.toThrow(/permission denied/);
  });

  it("premium content opens for an active entitlement only", async () => {
    const read = (uid: string) =>
      as("authenticated", uid, () => db.query(`select public.exercise_body('drill:vip', 1)`)).then(
        () => 1,
        (e: Error) => (/premium exercise/.test(e.message) ? 0 : Promise.reject(e)),
      );
    expect(await read(PREMIUM)).toBe(1);
    expect(await read(FREE)).toBe(0);
    expect(await read(EXPIRED)).toBe(0);
  });

  it("a learner reads only their own entitlement", async () => {
    const r = await as("authenticated", PREMIUM, () => db.query<{ user_id: string }>(`select user_id from public.entitlements`));
    expect(r.rows).toEqual([{ user_id: PREMIUM }]);
    expect((await as("authenticated", FREE, () => db.query(`select * from public.entitlements`))).rows).toEqual([]);
  });

  it.each([
    ["grant themselves premium", `insert into public.entitlements (user_id, plan, source) values ('${FREE}', 'premium', 'manual')`],
    ["extend an expired entitlement", `update public.entitlements set valid_until = null where user_id = '${EXPIRED}'`],
    ["delete an entitlement", `delete from public.entitlements`],
    ["reset their AI usage", `update public.ai_usage set requests = 0`],
    ["read the global budget", `select * from public.ai_budget`],
    ["reserve AI budget directly", `select public.ai_reserve('${FREE}', 1, 99, 99, 999999999, 0)`],
    ["settle AI cost directly", `select public.ai_settle('${FREE}', 0, 0, 0, 0)`],
  ])("a learner cannot %s", async (_what, sql) => {
    await expect(as("authenticated", FREE, () => db.query(sql))).rejects.toThrow(/permission denied/);
  });

  it("a learner can register interest once, for themselves only", async () => {
    await as("authenticated", FREE, () => db.query(`insert into public.premium_interest (user_id) values ($1)`, [FREE]));
    await expect(as("authenticated", FREE, () => db.query(`insert into public.premium_interest (user_id) values ($1)`, [PREMIUM]))).rejects.toThrow(/row-level security/);
    await expect(as("authenticated", FREE, () => db.query(`insert into public.premium_interest (user_id) values ($1)`, [FREE]))).rejects.toThrow(/duplicate key/);
  });
});

describe("AI spending caps", () => {
  it("refuses learners without an active entitlement", async () => {
    expect(await reserve(FREE)).toBe("not_premium");
    expect(await reserve(EXPIRED)).toBe("not_premium");
  });

  it("enforces the per-user daily limit", async () => {
    expect(await reserve(PREMIUM)).toBe("ok");
    expect(await reserve(PREMIUM)).toBe("ok");
    expect(await reserve(PREMIUM)).toBe("daily_limit");
  });

  it("settling releases the reservation and records the real cost and tokens", async () => {
    await as("service_role", null, () => db.query(`select public.ai_settle($1, 100000, 1200, 300, 42000)`, [PREMIUM]));
    const r = await as("authenticated", PREMIUM, () =>
      db.query<{ requests: number; reserved_microusd: string; cost_microusd: string; input_tokens: string }>(`select requests, reserved_microusd, cost_microusd, input_tokens from public.ai_usage`),
    );
    expect(r.rows[0]).toMatchObject({ requests: 2 });
    expect(Number(r.rows[0].reserved_microusd)).toBe(100_000);
    expect(Number(r.rows[0].cost_microusd)).toBe(42_000);
    expect(Number(r.rows[0].input_tokens)).toBe(1200);
  });

  it("stops everyone once the global daily dollar cap would be exceeded", async () => {
    await db.query(`insert into auth.users (id) values ('66666666-6666-4666-8666-666666666666')`);
    await db.query(`insert into public.entitlements (user_id, plan, source) values ('66666666-6666-4666-8666-666666666666', 'premium', 'pilot')`);
    expect(await reserve("66666666-6666-4666-8666-666666666666", 900_000)).toBe("budget");
    expect(await reserve("66666666-6666-4666-8666-666666666666", 100_000)).toBe("ok");
  });

  it("rate-limits bursts from one learner", async () => {
    await db.query(`insert into auth.users (id) values ('77777777-7777-4777-8777-777777777777')`);
    await db.query(`insert into public.entitlements (user_id, plan, source) values ('77777777-7777-4777-8777-777777777777', 'premium', 'pilot')`);
    expect(await reserve("77777777-7777-4777-8777-777777777777", 1, 60_000)).toBe("ok");
    expect(await reserve("77777777-7777-4777-8777-777777777777", 1, 60_000)).toBe("too_fast");
  });

  it("deleting an account removes its entitlement, interest and usage", async () => {
    await db.query(`delete from auth.users where id = $1`, [FREE]);
    const r = await db.query(`select 1 from public.premium_interest where user_id = $1 union all select 1 from public.ai_usage where user_id = $1`, [FREE]);
    expect(r.rows).toEqual([]);
  });
});
