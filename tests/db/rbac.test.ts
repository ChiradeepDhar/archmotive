import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { migratedDb, runAs } from './harness';

const ADMIN = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
let db: PGlite;
beforeAll(async () => {
  db = await migratedDb();
  await db.query('insert into auth.users (id) values ($1), ($2)', [ADMIN, USER]);
});
beforeEach(async () => {
  await db.exec('delete from public.user_roles');
  await db.query("insert into public.user_roles values ($1, 'admin')", [ADMIN]);
});
afterAll(async () => { await db?.close(); });
const access = (id: string) => runAs(db, 'authenticated', id, () => db.query<{ a: { role: string; permissions: string[] } }>('select public.current_access() as a')).then((r) => r.rows[0].a);

describe('application RBAC', () => {
  it('gives unassigned accounts the learner role and grants analytics.read only to admin', async () => {
    expect(await access(USER)).toEqual({ role: 'learner', permissions: [] });
    expect(await access(ADMIN)).toEqual({ role: 'admin', permissions: ['analytics.read', 'customers.read'] });
    await expect(runAs(db, 'anon', null, () => db.query('select public.current_access()'))).rejects.toThrow(/permission denied/);
    await expect(runAs(db, 'authenticated', null, () => db.query('select public.current_access()'))).rejects.toThrow(/Sign in required/);
  });
  it('blocks self-promotion and permission editing even by an app admin', async () => {
    for (const id of [ADMIN, USER]) {
      await expect(runAs(db, 'authenticated', id, () => db.query("insert into public.user_roles values ($1, 'admin')", [USER]))).rejects.toThrow(/permission denied/);
      await expect(runAs(db, 'authenticated', id, () => db.query("update public.user_roles set role = 'admin'"))).rejects.toThrow(/permission denied/);
      await expect(runAs(db, 'authenticated', id, () => db.query("delete from public.role_permissions"))).rejects.toThrow(/permission denied/);
    }
    await expect(db.exec("insert into public.role_permissions values ('learner', 'analytics.read')")).rejects.toThrow(/analytics_requires_admin/);
  });
  it('exposes only the caller’s role and permissions, not the admin identity', async () => {
    expect((await runAs(db, 'authenticated', USER, () => db.query('select * from public.user_roles'))).rows).toEqual([]);
    expect((await runAs(db, 'authenticated', USER, () => db.query('select * from public.role_permissions'))).rows).toEqual([]);
    expect((await runAs(db, 'authenticated', ADMIN, () => db.query('select * from public.user_roles'))).rows).toEqual([{ user_id: ADMIN, role: 'admin' }]);
  });
  it('re-evaluates roles and permissions at each request, without waiting for a new JWT', async () => {
    expect((await access(ADMIN)).permissions).toEqual(['analytics.read', 'customers.read']);
    await db.query("update public.user_roles set role = 'learner' where user_id = $1", [ADMIN]);
    expect(await access(ADMIN)).toEqual({ role: 'learner', permissions: [] });
    await expect(runAs(db, 'authenticated', ADMIN, () => db.query('select public.analytics_summary()'))).rejects.toThrow(/permission required/);
    await db.query("update public.user_roles set role = 'admin' where user_id = $1", [ADMIN]);
    await db.exec("delete from public.role_permissions where permission = 'analytics.read'");
    expect(await access(ADMIN)).toEqual({ role: 'admin', permissions: ['customers.read'] });
    await db.exec("insert into public.role_permissions values ('admin', 'analytics.read')");
  });
  it('has removed the old analytics-specific membership mechanism', async () => {
    const result = await db.query<{ old_table: string | null; old_function: string | null }>("select to_regclass('public.analytics_admins')::text as old_table, to_regprocedure('public.is_analytics_admin()')::text as old_function");
    expect(result.rows[0]).toEqual({ old_table: null, old_function: null });
  });
});
