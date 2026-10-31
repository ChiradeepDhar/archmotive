-- Production inventory: read-only. Run in the Supabase SQL editor (Database → SQL editor) and share
-- only the aggregate results. Nothing here reads learner rows, emails, code or notes.
-- The editor shows only the last result of a script, so highlight one numbered block at a time
-- and use "Run selected". Compare the output with docs/READINESS_PROGRESS.md ("Production baseline").

-- 1. Server and size.
select version() as server_version,
       pg_size_pretty(pg_database_size(current_database())) as database_size,
       pg_database_size(current_database()) as database_bytes;

-- 2. Which migrations are applied: one marker object per migration.
select m.migration, m.marker, (m.present) as applied
from (values
  ('0001_learner_data',         'table public.workspaces',              to_regclass('public.workspaces') is not null),
  ('0002_content_registry',     'table public.exercises',               to_regclass('public.exercises') is not null),
  ('0003_premium_ai',           'table public.ai_budget',               to_regclass('public.ai_budget') is not null),
  ('0004_advisor_followups',    'function public.has_premium()',        to_regprocedure('public.has_premium()') is not null),
  ('0005_visitor_analytics',    'table public.analytics_visitors',      to_regclass('public.analytics_visitors') is not null),
  ('0006_exclusive_analytics',  'function analytics_set_owner_by_email',to_regprocedure('public.analytics_set_owner_by_email(text)') is not null),
  ('0007_application_rbac',     'table public.user_roles',              to_regclass('public.user_roles') is not null),
  ('0008_bound_analytics',      'table public.analytics_budget',        to_regclass('public.analytics_budget') is not null),
  ('0009_solution_reveals',     'table public.solution_reveals',        to_regclass('public.solution_reveals') is not null),
  ('0010_repository_labs',      'table public.lab_submissions',         to_regclass('public.lab_submissions') is not null),
  ('0011_system_design_academy','academy keys allowed in workspaces',   exists (select 1 from pg_constraint where conname = 'workspaces_key_check' and pg_get_constraintdef(oid) like '%academy:%')),
  ('0012_operations',           'table ops.backup_verifications',       to_regclass('ops.backup_verifications') is not null)
) as m(migration, marker, present)
order by 1;

-- 3. Size and estimated rows per table (estimates from statistics, not exact counts).
select schemaname, relname,
       pg_size_pretty(pg_total_relation_size(relid)) as total_size,
       pg_total_relation_size(relid) as total_bytes,
       pg_size_pretty(pg_indexes_size(relid)) as index_size,
       n_live_tup as estimated_rows,
       n_dead_tup as estimated_dead_rows,
       last_autovacuum
from pg_stat_user_tables
where schemaname in ('public', 'auth', 'ops')
order by pg_total_relation_size(relid) desc
limit 30;

-- 4. Row-level security: every public table should have it switched on (expect no rows).
select c.relname as table_without_rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

-- 5. Policies, functions and what anon/authenticated may execute (names only).
select (select count(*) from pg_policies where schemaname = 'public') as policies,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public') as functions;
select p.proname as function_executable_by_anon
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
order by 1;

-- 6. Scheduling available for the retention job (stage 4)?
select name, installed_version from pg_available_extensions where name = 'pg_cron';

-- 7. Accounts, without identifying anyone.
select count(*) as accounts,
       count(*) filter (where last_sign_in_at > now() - interval '30 days') as signed_in_last_30_days
from auth.users;
