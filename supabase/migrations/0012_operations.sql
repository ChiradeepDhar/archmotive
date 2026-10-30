-- Operations bookkeeping, outside the API.
--
-- The `ops` schema is not exposed by the Data API and grants nothing to anon or authenticated.
-- It records verified backups (a restore drill that succeeded) and retention runs, and holds
-- operational limits. Destructive maintenance added later checks `ops.backup_verified_within`
-- first, so nothing is removed unless a backup was restored successfully recently.
--
-- It also adds the permissions later stages use. A new enum value cannot be used in the
-- transaction that adds it, so they are added here and used from the next migration on.

create schema if not exists ops;
revoke all on schema ops from public, anon, authenticated;

create table ops.backup_verifications (
  id          bigint      generated always as identity primary key,
  -- The encrypted backup archive, as uploaded by the backup workflow.
  dump_sha256 text        not null check (dump_sha256 ~ '^[0-9a-f]{64}$'),
  dump_bytes  bigint      not null check (dump_bytes > 0),
  -- Row counts per table, as counted in production and again after the restore.
  tables      jsonb       not null check (jsonb_typeof(tables) = 'object'),
  status      text        not null check (status in ('verified', 'failed')),
  detail      text        check (char_length(detail) <= 2000),
  run_url     text        check (char_length(run_url) <= 300),
  verified_at timestamptz not null default now()
);
create index backup_verifications_recent_idx on ops.backup_verifications (verified_at desc) where status = 'verified';

create table ops.retention_runs (
  id          bigint      generated always as identity primary key,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  dry_run     boolean     not null,
  status      text        not null check (status in ('running', 'completed', 'refused', 'failed')),
  counts      jsonb       not null default '{}'::jsonb check (jsonb_typeof(counts) = 'object'),
  detail      text        check (char_length(detail) <= 2000)
);

-- Operational limits, changed by the owner in the SQL editor (e.g. the per-account storage budget).
create table ops.limits (
  name  text   primary key check (name ~ '^[a-z_]{1,40}$'),
  value bigint not null check (value >= 0),
  note  text   check (char_length(note) <= 300)
);

revoke all on all tables in schema ops from public, anon, authenticated;

-- True when a backup was restored successfully within the window. Maintenance that deletes or
-- compacts data calls this and refuses to run otherwise.
create function ops.backup_verified_within(p_window interval) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from ops.backup_verifications v where v.status = 'verified' and v.verified_at > now() - p_window
  )
$$;
revoke all on function ops.backup_verified_within(interval) from public, anon, authenticated;

alter type public.app_permission add value if not exists 'customers.read';
alter type public.app_permission add value if not exists 'ops.manage';
