// The public visits endpoint can be called by any script with any visitor id, so the database itself
// must bound what it stores. These checks pin the daily browser limit, the daily event limit and the
// short retention of raw view events (migration 0008).
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { migratedDb, runAs } from './harness';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
let db: PGlite;

const record = (visitor: string, view = true, page = '/') =>
  runAs(db, 'service_role', null, () => db.query<{ r: string }>('select public.analytics_record($1, $2, $3, $4) as r', [visitor, page, crypto.randomUUID(), view])).then((r) => r.rows[0].r);
const count = (table: string) => db.query<{ n: number }>(`select count(*)::int as n from public.${table}`).then((r) => r.rows[0].n);

beforeAll(async () => {
  db = await migratedDb();
});
beforeEach(async () => {
  await db.exec('delete from public.analytics_views; delete from public.analytics_visitors; delete from public.analytics_daily; delete from public.analytics_budget;');
});

describe('analytics storage is bounded against scripted traffic', () => {
  it('counts at most 1,000 distinct browsers a day, while browsers already counted keep counting', async () => {
    expect(await record(A)).toBe('ok');
    await db.exec("update public.analytics_budget set browsers = 1000; update public.analytics_visitors set last_view = now() - interval '1 minute', last_seen = now() - interval '1 minute'");
    expect(await record(B)).toBe('limit');
    expect(await record(A, true, '/practice')).toBe('ok');
    expect(await count('analytics_visitors')).toBe(1);
  });

  it('accepts at most 50,000 events a day across all browsers', async () => {
    expect(await record(A)).toBe('ok');
    await db.exec("update public.analytics_budget set accepted = 50000; update public.analytics_visitors set last_view = now() - interval '1 minute', last_seen = now() - interval '1 minute'");
    expect(await record(A, true, '/app')).toBe('limit');
    expect(await record(B)).toBe('limit');
  });

  it('keeps raw view events for two days only; daily totals keep their 30 days', async () => {
    await db.query(
      `insert into public.analytics_views values
         (gen_random_uuid(), $1, '/', now() - interval '3 days'),
         (gen_random_uuid(), $1, '/', (now() at time zone 'UTC')::date - interval '12 hours')`,
      [B],
    );
    await db.query("insert into public.analytics_daily values ((now() at time zone 'UTC')::date - 10, $1, '/', 4)", [B]);
    expect(await record(A)).toBe('ok'); // first accepted request of the day runs retention
    const kept = await db.query<{ age: string }>("select (now() - received_at) > interval '2 days' as age from public.analytics_views where visitor_hash = $1", [B]);
    expect(kept.rows).toEqual([{ age: false }]);
    expect(await count('analytics_daily')).toBe(2);
  });
});
