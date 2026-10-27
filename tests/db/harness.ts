// Real PostgreSQL (PGlite) with Supabase's roles, default privileges and auth.uid() reproduced,
// and every migration in supabase/migrations applied in order.
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

// Mirrors what Supabase provides before any project migration runs.
const SUPABASE_BASELINE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    email_confirmed_at timestamptz,
    raw_app_meta_data jsonb not null default '{}'::jsonb,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`;

export type Role = "anon" | "authenticated" | "content_publisher" | "service_role";

export async function migratedDb(through?: string): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SUPABASE_BASELINE);
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql") && (!through || n <= through)).sort()) {
    await db.exec(readFileSync(new URL(f, dir), "utf8"));
  }
  return db;
}

/** Runs fn as a database role, with auth.uid() returning uid. */
export async function runAs<T>(db: PGlite, role: Role, uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]);
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}
