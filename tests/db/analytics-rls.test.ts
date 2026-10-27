import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { migratedDb, runAs } from './harness';

const OWNER = '11111111-1111-4111-8111-111111111111';
const LEARNER = '22222222-2222-4222-8222-222222222222';
const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
let db: PGlite;
const record = (visitor = A, view = true, event = crypto.randomUUID(), page = '/') =>
  runAs(db, 'service_role', null, () => db.query<{ r: string }>('select public.analytics_record($1, $2, $3, $4) as r', [visitor, page, event, view])).then((r) => r.rows[0].r);
const summary = () => runAs(db, 'authenticated', OWNER, () => db.query<{ r: { activeNow: number; uniqueToday: number; unique7Days: number; unique30Days: number; pageViewsToday: number; days: { visitors: number; views: number }[] } }>('select public.analytics_summary() as r')).then((r) => r.rows[0].r);

beforeAll(async () => {
  db = await migratedDb();
  await db.query('insert into auth.users (id) values ($1), ($2)', [OWNER, LEARNER]);
});
beforeEach(async () => {
  await db.exec('delete from public.analytics_views; delete from public.analytics_visitors; delete from public.analytics_daily; delete from public.analytics_budget; delete from public.user_roles;');
  await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [OWNER]);
  await db.query("update auth.users set email = 'owner@example.test', email_confirmed_at = now(), raw_app_meta_data = '{\"provider\":\"github\",\"providers\":[\"github\"]}' where id = $1", [OWNER]);
  await db.query("update auth.users set email = 'learner@example.test', email_confirmed_at = null, raw_app_meta_data = '{}', raw_user_meta_data = '{}' where id = $1", [LEARNER]);
});
afterAll(async () => { await db?.close(); });

describe('private visitor analytics', () => {
  it('allows exactly one owner and resolves only a confirmed GitHub account by email', async () => {
    await expect(db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [LEARNER])).rejects.toThrow(/application_single_admin/);
    const result = await runAs(db, 'service_role', null, () => db.query<{ owner_id: string }>("select public.set_application_admin(' OWNER@EXAMPLE.TEST ') as owner_id"));
    expect(result.rows[0].owner_id).toBe(OWNER);
    expect((await db.query("select user_id from public.user_roles where role = 'admin'")).rows).toEqual([{ user_id: OWNER }]);
  });

  it('denies self-activation by email even when the caller supplies the real owner email', async () => {
    for (const role of ['anon', 'authenticated'] as const) {
      await expect(runAs(db, role, LEARNER, () => db.query("select public.set_application_admin('owner@example.test')"))).rejects.toThrow(/permission denied/);
    }
    expect((await summary()).uniqueToday).toBe(0);
  });

  it('does not trust unconfirmed emails, user-editable metadata or a non-GitHub account', async () => {
    await db.query("update auth.users set raw_user_meta_data = '{\"email\":\"owner@example.test\",\"email_verified\":true,\"provider\":\"github\",\"is_admin\":true}' where id = $1", [LEARNER]);
    const assign = (email: string) => runAs(db, 'service_role', null, () => db.query('select public.set_application_admin($1)', [email]));
    await expect(assign('learner@example.test')).rejects.toThrow(/unique confirmed GitHub account/);
    await db.query('update auth.users set email_confirmed_at = now() where id = $1', [LEARNER]);
    await expect(assign('learner@example.test')).rejects.toThrow(/unique confirmed GitHub account/);
    await expect(assign('missing@example.test')).rejects.toThrow(/unique confirmed GitHub account/);
    expect((await db.query("select user_id from public.user_roles where role = 'admin'")).rows).toEqual([{ user_id: OWNER }]);
  });

  it('transfers ownership atomically and immediately blocks the former owner in the database', async () => {
    await record();
    await db.query("update auth.users set email_confirmed_at = now(), raw_app_meta_data = '{\"providers\":[\"github\"]}' where id = $1", [LEARNER]);
    await runAs(db, 'service_role', null, () => db.query("select public.set_application_admin('learner@example.test')"));
    await expect(summary()).rejects.toThrow(/permission required/i);
    const next = await runAs(db, 'authenticated', LEARNER, () => db.query<{ r: { uniqueToday: number } }>('select public.analytics_summary() as r'));
    expect(next.rows[0].r.uniqueToday).toBe(1);
    expect((await db.query("select user_id from public.user_roles where role = 'admin'")).rows).toEqual([{ user_id: LEARNER }]);
  });

  it('denies anonymous reporting, client ingestion, and self-appointed owners', async () => {
    await expect(runAs(db, 'anon', null, () => db.query('select public.analytics_summary()'))).rejects.toThrow(/permission denied/);
    await expect(runAs(db, 'authenticated', LEARNER, () => db.query('select public.analytics_summary()'))).rejects.toThrow(/permission required/i);
    for (const role of ['anon', 'authenticated'] as const) {
      await expect(runAs(db, role, LEARNER, () => db.query('select public.analytics_record($1, $2, $3, true)', [A, '/', crypto.randomUUID()]))).rejects.toThrow(/permission denied/);
      await expect(runAs(db, role, LEARNER, () => db.query("insert into public.user_roles values ($1, 'admin')", [LEARNER]))).rejects.toThrow(/permission denied/);
    }
  });

  it('hides raw activity from ordinary learners, while the owner can report', async () => {
    await record();
    for (const table of ['analytics_visitors', 'analytics_views', 'analytics_daily', 'user_roles']) {
      expect((await runAs(db, 'authenticated', LEARNER, () => db.query(`select * from public.${table}`))).rows).toEqual([]);
    }
    expect((await summary()).uniqueToday).toBe(1);
    const funcs = await db.query<{ prosecdef: boolean }>("select prosecdef from pg_proc where proname in ('has_permission', 'current_access', 'analytics_summary', 'analytics_record')");
    expect(funcs.rows.every((r) => !r.prosecdef)).toBe(true);
  });

  it('deduplicates retries and repeat browsers; pulses do not add page views', async () => {
    const event = crypto.randomUUID();
    expect(await record(A, true, event)).toBe('ok');
    expect(await record(A, true, event)).toBe('duplicate');
    expect(await record(A, false)).toBe('too_fast');
    await db.exec("update public.analytics_visitors set last_seen = now() - interval '1 minute', last_view = now() - interval '1 minute'");
    expect(await record(A, false)).toBe('ok');
    expect(await record(A, true, crypto.randomUUID(), '/practice')).toBe('ok');
    expect(await record(B)).toBe('ok');
    const result = await summary();
    expect(result).toMatchObject({ activeNow: 2, uniqueToday: 2, unique7Days: 2, unique30Days: 2, pageViewsToday: 3 });
    expect(result.days).toHaveLength(7);
    expect(result.days.at(-1)).toMatchObject({ visitors: 2, views: 3 });
  });

  it('counts visible activity after midnight even without a new page view', async () => {
    await record(A, false);
    expect(await summary()).toMatchObject({ uniqueToday: 1, activeNow: 1, pageViewsToday: 0 });
  });

  it('counts unique browsers across days instead of summing daily unique totals', async () => {
    await record(A);
    await db.query("insert into public.analytics_daily values ((now() at time zone 'UTC')::date - 1, $1, '/', 3), ((now() at time zone 'UTC')::date - 8, $2, '/', 1)", [A, B]);
    expect(await summary()).toMatchObject({ uniqueToday: 1, unique7Days: 1, unique30Days: 2, pageViewsToday: 1 });
    await db.exec("update public.analytics_visitors set last_seen = now() - interval '6 minutes'");
    expect((await summary()).activeNow).toBe(0);
  });

  it('rejects sensitive or arbitrary routes and enforces browser and site budgets', async () => {
    await expect(record(A, true, crypto.randomUUID(), '/auth/callback?token=secret')).rejects.toThrow(/Invalid analytics event/);
    await record(A);
    await db.exec("update public.analytics_visitors set last_view = now() - interval '1 minute'; update public.analytics_daily set views = 500");
    expect(await record(A)).toBe('limit');
    await db.exec('update public.analytics_budget set accepted = 100000');
    expect(await record(B)).toBe('limit');
    expect((await summary()).uniqueToday).toBe(1);
  });

  it('removes expired rows on the first accepted request of a UTC day', async () => {
    await db.query("insert into public.analytics_daily values ((now() at time zone 'UTC')::date - 30, $1, '/', 2)", [A]);
    await record(B);
    expect((await db.query('select * from public.analytics_daily where visitor_hash = $1', [A])).rows).toHaveLength(0);
    expect((await summary()).unique30Days).toBe(1);
  });
});
