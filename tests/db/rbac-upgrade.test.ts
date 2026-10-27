import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migratedDb } from './harness';

const ADMIN = '11111111-1111-4111-8111-111111111111';
const migration = (name: string) => readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8');

describe('RBAC deployment', () => {
  it('preserves an existing owner when migrating to the application admin role', async () => {
    const db = await migratedDb('0006_exclusive_analytics_owner.sql');
    try {
      await db.query('insert into auth.users (id) values ($1)', [ADMIN]);
      await db.query('insert into public.analytics_admins values ($1)', [ADMIN]);
      await db.exec(migration('0007_application_rbac.sql'));
      expect((await db.query('select user_id, role from public.user_roles')).rows).toEqual([{ user_id: ADMIN, role: 'admin' }]);
    } finally { await db.close(); }
  });
  it('rolls back the whole new schema if admin activation fails in an atomic deployment', async () => {
    const db = await migratedDb('0004_advisor_followups.sql');
    try {
      const sql = ['0005_visitor_analytics.sql', '0006_exclusive_analytics_owner.sql', '0007_application_rbac.sql'].map((name) => migration(name).replace(/^(begin;|commit;)\r?\n?/gim, '')).join('\n');
      await expect(db.exec(`begin;\n${sql}\nselect public.set_application_admin('missing@example.test');\ncommit;`)).rejects.toThrow(/unique confirmed GitHub account/);
      await db.exec('rollback');
      expect((await db.query<{ visitors: string | null; roles: string | null }>("select to_regclass('public.analytics_visitors')::text as visitors, to_regclass('public.user_roles')::text as roles")).rows[0]).toEqual({ visitors: null, roles: null });
    } finally { await db.close(); }
  });
});
