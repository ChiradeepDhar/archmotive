-- AfterMerge learner data, synced from the browser.
-- Every table is owned per user and protected by row-level security (RLS):
-- a signed-in user can reach only rows whose user_id is their own auth.uid().
-- The anon role (signed-out visitors) has no access to any of these tables.
-- Sizes are capped so one account cannot exhaust the free tier's 500 MB.

-- ---------------------------------------------------------------- workspaces
-- The learner's current code per mission: key 'project' (the track) or 'drill:<id>'.
create table public.workspaces (
  user_id     uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  key         text        not null check (key ~ '^(project|drill:[a-z0-9-]{1,48})$'),
  files       jsonb       not null check (jsonb_typeof(files) = 'object' and pg_column_size(files) <= 262144),
  active_file text        check (char_length(active_file) <= 200),
  seed        integer     not null check (seed between 1 and 2147483647),
  note        text        not null default '' check (char_length(note) <= 20000),
  updated_at  timestamptz not null,
  primary key (user_id, key)
);

-- ---------------------------------------------------------------- checkpoints
-- Immutable named snapshots of a workspace. No UPDATE is ever granted.
create table public.checkpoints (
  id            text        primary key check (id ~ '^cp_[a-z0-9]{6,40}$'),
  user_id       uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  workspace_key text        not null check (workspace_key ~ '^(project|drill:[a-z0-9-]{1,48})$'),
  label         text        not null check (char_length(label) between 1 and 160),
  files         jsonb       not null check (jsonb_typeof(files) = 'object' and pg_column_size(files) <= 262144),
  auto          boolean     not null default false,
  mission_id    text        check (char_length(mission_id) <= 64),
  created_at    timestamptz not null
);
create index checkpoints_owner_idx on public.checkpoints (user_id, workspace_key, created_at desc);

-- ---------------------------------------------------------------- runs
-- Run summaries only. Full traces stay in the browser to keep the database small.
create table public.runs (
  id               text        primary key check (id ~ '^run_[a-z0-9]{6,40}$'),
  user_id          uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  workspace_key    text        not null check (workspace_key ~ '^(project|drill:[a-z0-9-]{1,48})$'),
  mission_id       text        not null check (char_length(mission_id) <= 64),
  scenario_id      text        not null check (char_length(scenario_id) <= 80),
  scenario_version integer     not null check (scenario_version >= 1),
  seed             integer     not null,
  runner_version   text        not null check (char_length(runner_version) <= 40),
  verdict          text        not null check (verdict in ('passed', 'failed', 'error')),
  run_status       text        not null check (char_length(run_status) <= 40),
  passed           integer     not null check (passed >= 0),
  total            integer     not null check (total >= 0),
  checks           jsonb       not null check (jsonb_typeof(checks) = 'array' and pg_column_size(checks) <= 32768),
  created_at       timestamptz not null
);
create index runs_owner_idx on public.runs (user_id, workspace_key, created_at desc);

-- ---------------------------------------------------------------- progress
-- One row per user: chapter and drill completion, practice days, milestones, XP.
create table public.progress (
  user_id    uuid        primary key default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb       not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 65536),
  updated_at timestamptz not null
);

-- ---------------------------------------------------------------- retention
-- Keep the newest 50 runs and 30 automatic checkpoints per workspace; named checkpoints are kept.
create function public.prune_runs() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.runs r
  where r.user_id = new.user_id and r.workspace_key = new.workspace_key
    and r.id not in (
      select k.id from public.runs k
      where k.user_id = new.user_id and k.workspace_key = new.workspace_key
      order by k.created_at desc limit 50
    );
  return null;
end;
$$;
create trigger runs_prune after insert on public.runs for each row execute function public.prune_runs();

create function public.prune_auto_checkpoints() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.auto then
    delete from public.checkpoints c
    where c.user_id = new.user_id and c.workspace_key = new.workspace_key and c.auto
      and c.id not in (
        select k.id from public.checkpoints k
        where k.user_id = new.user_id and k.workspace_key = new.workspace_key and k.auto
        order by k.created_at desc limit 30
      );
  end if;
  return null;
end;
$$;
create trigger checkpoints_prune after insert on public.checkpoints for each row execute function public.prune_auto_checkpoints();

-- ---------------------------------------------------------------- row-level security
alter table public.workspaces  enable row level security;
alter table public.checkpoints enable row level security;
alter table public.runs        enable row level security;
alter table public.progress    enable row level security;

-- (select auth.uid()) is evaluated once per statement instead of once per row.
create policy "workspaces: owner reads"    on public.workspaces for select to authenticated using ((select auth.uid()) = user_id);
create policy "workspaces: owner inserts"  on public.workspaces for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "workspaces: owner updates"  on public.workspaces for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "workspaces: owner deletes"  on public.workspaces for delete to authenticated using ((select auth.uid()) = user_id);

create policy "checkpoints: owner reads"   on public.checkpoints for select to authenticated using ((select auth.uid()) = user_id);
create policy "checkpoints: owner inserts" on public.checkpoints for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "checkpoints: owner deletes" on public.checkpoints for delete to authenticated using ((select auth.uid()) = user_id);

create policy "runs: owner reads"          on public.runs for select to authenticated using ((select auth.uid()) = user_id);
create policy "runs: owner inserts"        on public.runs for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "runs: owner deletes"        on public.runs for delete to authenticated using ((select auth.uid()) = user_id);

create policy "progress: owner reads"      on public.progress for select to authenticated using ((select auth.uid()) = user_id);
create policy "progress: owner inserts"    on public.progress for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "progress: owner updates"    on public.progress for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- privileges
-- Supabase grants ALL on new tables to anon and authenticated by default (including TRUNCATE,
-- which RLS does not cover). Start from nothing and grant only what the app uses.
revoke all on public.workspaces, public.checkpoints, public.runs, public.progress from anon, authenticated;
grant select, insert, update, delete on public.workspaces  to authenticated;
grant select, insert, delete         on public.checkpoints to authenticated;
grant select, insert, delete         on public.runs        to authenticated;
grant select, insert, update         on public.progress    to authenticated;

revoke all on function public.prune_runs() from public, anon, authenticated;
revoke all on function public.prune_auto_checkpoints() from public, anon, authenticated;

-- ---------------------------------------------------------------- account deletion
-- Lets a signed-in user irreversibly delete their own account; every table above cascades.
create function public.delete_current_user() returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  delete from auth.users where id = uid;
end;
$$;
revoke all on function public.delete_current_user() from public, anon;
grant execute on function public.delete_current_user() to authenticated;
