-- Durable learner state (findings F08, F10, F21, F22).
--
-- 1. Server ordering. Every write to learner data gets a server sequence number and receipt time,
--    set by the database (a client cannot supply or change them). Sync pages by the sequence, and
--    retention orders by it instead of client-supplied times.
-- 2. No resurrection. Deleting a checkpoint or run (including by pruning) leaves a tombstone, which
--    other devices apply, and an old device can never upload that record again.
-- 3. Durable achievements. The first passing practice attempt of each exercise is recorded in
--    user_problem_state and never removed by pruning, so whether a solution reveal came after a
--    solve no longer depends on old runs still existing. These are practice results from the
--    browser, labelled as such; server-verified results are separate (a later stage).
-- 4. Storage budget. Bytes stored per account (workspaces, checkpoints, lab submissions) are
--    counted on every write; a write that grows an account past its budget is refused with
--    SQLSTATE 53400. The budget is the row 'account_bytes' in ops.limits (8 MB by default).

-- ---------------------------------------------------------------- 1. server ordering
create sequence public.learner_change_seq;
revoke all on sequence public.learner_change_seq from public, anon, authenticated;

alter table public.workspaces      add column server_seq bigint, add column server_received_at timestamptz;
alter table public.checkpoints     add column server_seq bigint, add column server_received_at timestamptz;
alter table public.runs            add column server_seq bigint, add column server_received_at timestamptz;
alter table public.progress        add column server_seq bigint, add column server_received_at timestamptz;
alter table public.lab_submissions add column server_seq bigint, add column server_received_at timestamptz;

-- Existing rows, in their stored order, before the triggers exist.
update public.workspaces      set server_seq = nextval('public.learner_change_seq'), server_received_at = updated_at;
update public.checkpoints     set server_seq = nextval('public.learner_change_seq'), server_received_at = created_at;
update public.runs            set server_seq = nextval('public.learner_change_seq'), server_received_at = created_at;
update public.progress        set server_seq = nextval('public.learner_change_seq'), server_received_at = updated_at;
update public.lab_submissions set server_seq = nextval('public.learner_change_seq'), server_received_at = created_at;

alter table public.workspaces      alter column server_seq set not null, alter column server_received_at set not null;
alter table public.checkpoints     alter column server_seq set not null, alter column server_received_at set not null;
alter table public.runs            alter column server_seq set not null, alter column server_received_at set not null;
alter table public.progress        alter column server_seq set not null, alter column server_received_at set not null;
alter table public.lab_submissions alter column server_seq set not null, alter column server_received_at set not null;

create index workspaces_sync_idx      on public.workspaces (user_id, server_seq);
create index checkpoints_sync_idx     on public.checkpoints (user_id, server_seq);
create index runs_sync_idx            on public.runs (user_id, server_seq);
create index lab_submissions_sync_idx on public.lab_submissions (user_id, server_seq);

create function public.stamp_server_receipt() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.server_seq := nextval('public.learner_change_seq');
  new.server_received_at := now();
  return new;
end;
$$;
revoke all on function public.stamp_server_receipt() from public, anon, authenticated;
create trigger workspaces_c_receipt      before insert or update on public.workspaces      for each row execute function public.stamp_server_receipt();
create trigger checkpoints_c_receipt     before insert or update on public.checkpoints     for each row execute function public.stamp_server_receipt();
create trigger runs_c_receipt            before insert or update on public.runs            for each row execute function public.stamp_server_receipt();
create trigger progress_c_receipt        before insert or update on public.progress        for each row execute function public.stamp_server_receipt();
create trigger lab_submissions_c_receipt before insert or update on public.lab_submissions for each row execute function public.stamp_server_receipt();

-- Retention keeps the newest by server order, not by a time the client chose.
create or replace function public.prune_runs() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.runs r
  where r.user_id = new.user_id and r.workspace_key = new.workspace_key
    and r.id not in (
      select k.id from public.runs k
      where k.user_id = new.user_id and k.workspace_key = new.workspace_key
      order by k.server_seq desc limit 50
    );
  return null;
end;
$$;
create or replace function public.prune_auto_checkpoints() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.auto then
    delete from public.checkpoints c
    where c.user_id = new.user_id and c.workspace_key = new.workspace_key and c.auto
      and c.id not in (
        select k.id from public.checkpoints k
        where k.user_id = new.user_id and k.workspace_key = new.workspace_key and k.auto
        order by k.server_seq desc limit 30
      );
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------- 2. tombstones
create table public.sync_tombstones (
  user_id     uuid        not null references auth.users (id) on delete cascade,
  table_name  text        not null check (table_name in ('checkpoints', 'runs')),
  record_key  text        not null check (char_length(record_key) <= 64),
  server_seq  bigint      not null,
  deleted_at  timestamptz not null default now(),
  primary key (user_id, table_name, record_key)
);
create index sync_tombstones_sync_idx on public.sync_tombstones (user_id, server_seq);
alter table public.sync_tombstones enable row level security;
revoke all on public.sync_tombstones from public, anon, authenticated;
grant select on public.sync_tombstones to authenticated;
create policy "sync_tombstones: owner reads" on public.sync_tombstones
  for select to authenticated using ((select auth.uid()) = user_id);

create function public.record_tombstone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Deleting the account removes everything; there is nobody left to sync to.
  if not exists (select 1 from auth.users u where u.id = old.user_id) then
    return old;
  end if;
  insert into public.sync_tombstones (user_id, table_name, record_key, server_seq)
  values (old.user_id, tg_table_name, old.id, nextval('public.learner_change_seq'))
  on conflict (user_id, table_name, record_key) do update set server_seq = excluded.server_seq, deleted_at = now();
  return old;
end;
$$;
revoke all on function public.record_tombstone() from public, anon, authenticated;
create trigger checkpoints_tombstone after delete on public.checkpoints for each row execute function public.record_tombstone();
create trigger runs_tombstone        after delete on public.runs        for each row execute function public.record_tombstone();

-- A deleted record never comes back, even from a device that was offline when it was deleted.
create function public.skip_tombstoned() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.sync_tombstones t
    where t.user_id = new.user_id and t.table_name = tg_table_name and t.record_key = new.id
  ) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function public.skip_tombstoned() from public, anon, authenticated;
create trigger checkpoints_a_tombstone_guard before insert on public.checkpoints for each row execute function public.skip_tombstoned();
create trigger runs_a_tombstone_guard        before insert on public.runs        for each row execute function public.skip_tombstoned();

-- ---------------------------------------------------------------- 3. durable achievements
create table public.user_problem_state (
  user_id           uuid        not null references auth.users (id) on delete cascade,
  exercise_id       text        not null check (char_length(exercise_id) <= 80),
  first_pass_at     timestamptz not null,
  -- Where the first pass came from. All of these are browser practice results.
  first_pass_source text        not null check (first_pass_source in ('run', 'lab_submission', 'legacy')),
  kind              text        not null default 'practice' check (kind = 'practice'),
  primary key (user_id, exercise_id)
);
alter table public.user_problem_state enable row level security;
revoke all on public.user_problem_state from public, anon, authenticated;
grant select on public.user_problem_state to authenticated;
create policy "user_problem_state: owner reads" on public.user_problem_state
  for select to authenticated using ((select auth.uid()) = user_id);

create function public.record_first_pass() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Separate statements: a record field is resolved when its statement first runs, and runs and
  -- lab_submissions name the exercise differently.
  if new.verdict <> 'passed' then
    return null;
  elsif tg_table_name = 'runs' then
    insert into public.user_problem_state (user_id, exercise_id, first_pass_at, first_pass_source)
    values (new.user_id, new.mission_id, now(), 'run')
    on conflict (user_id, exercise_id) do nothing;
  else
    insert into public.user_problem_state (user_id, exercise_id, first_pass_at, first_pass_source)
    values (new.user_id, new.lab_id, now(), 'lab_submission')
    on conflict (user_id, exercise_id) do nothing;
  end if;
  return null;
end;
$$;
revoke all on function public.record_first_pass() from public, anon, authenticated;
create trigger runs_first_pass            after insert on public.runs            for each row execute function public.record_first_pass();
create trigger lab_submissions_first_pass after insert on public.lab_submissions for each row execute function public.record_first_pass();

-- Passes recorded before this migration, at their original (client-reported) time.
insert into public.user_problem_state (user_id, exercise_id, first_pass_at, first_pass_source)
select user_id, exercise_id, min(at), 'legacy' from (
  select user_id, mission_id as exercise_id, created_at as at from public.runs where verdict = 'passed'
  union all
  select user_id, lab_id, created_at from public.lab_submissions where verdict = 'passed'
) passes
group by user_id, exercise_id
on conflict (user_id, exercise_id) do nothing;

-- A first reveal counts as "solved before" when a first pass is recorded, whether or not the run or
-- submission that earned it still exists. Otherwise unchanged from migration 0010.
create or replace function public.reveal_solution(p_exercise_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  ex public.exercises;
  sol public.exercise_solutions;
  rec public.solution_reveals;
  solved boolean;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  select * into ex from public.exercises where id = p_exercise_id and published;
  if ex.id is null or ex.current_revision is null then
    raise exception 'no such exercise' using errcode = 'P0002';
  end if;
  if ex.premium and not exists (
    select 1 from public.entitlements e where e.user_id = uid and (e.valid_until is null or e.valid_until > now())
  ) then
    raise exception 'premium exercise' using errcode = '42501';
  end if;
  select * into sol from public.exercise_solutions where exercise_id = ex.id and revision = ex.current_revision;
  if sol.exercise_id is null then
    raise exception 'no solution published' using errcode = 'P0002';
  end if;

  select * into rec from public.solution_reveals where user_id = uid and exercise_id = ex.id;
  if rec.user_id is null then
    perform pg_advisory_xact_lock(hashtextextended('solution_reveals:' || uid::text, 0));
    if (select count(*) from public.solution_reveals r
        where r.user_id = uid and r.revealed_at > now() - interval '1 day') >= 30 then
      raise exception 'daily reveal limit reached' using errcode = '54000';
    end if;
    solved := exists (select 1 from public.user_problem_state s where s.user_id = uid and s.exercise_id = ex.id);
    insert into public.solution_reveals (user_id, exercise_id, revision, solved_before)
    values (uid, ex.id, ex.current_revision, solved)
    on conflict (user_id, exercise_id) do nothing;
    select * into rec from public.solution_reveals where user_id = uid and exercise_id = ex.id;
  end if;

  return jsonb_build_object(
    'revision', sol.revision,
    'editorial', sol.editorial,
    'reference', coalesce(sol.files -> 'reference', '{}'::jsonb),
    'alternative', coalesce(sol.files -> 'alternative', '{}'::jsonb),
    'solvedBefore', rec.solved_before,
    'revealedAt', rec.revealed_at
  );
end;
$$;
revoke all on function public.reveal_solution(text) from public, anon;
grant execute on function public.reveal_solution(text) to authenticated;

-- ---------------------------------------------------------------- 4. storage budget
insert into ops.limits (name, value, note) values
  ('account_bytes', 8388608, 'Cloud storage per account: workspaces, checkpoints and lab submissions (bytes)')
on conflict (name) do nothing;

create table public.account_usage (
  user_id    uuid        primary key references auth.users (id) on delete cascade,
  bytes      bigint      not null default 0 check (bytes >= 0),
  updated_at timestamptz not null default now()
);
alter table public.account_usage enable row level security;
revoke all on public.account_usage from public, anon, authenticated;
grant select on public.account_usage to authenticated;
create policy "account_usage: owner reads" on public.account_usage
  for select to authenticated using ((select auth.uid()) = user_id);

-- After the row is written, so a duplicate skipped by ON CONFLICT DO NOTHING is not counted.
-- Raising here undoes the write: a write that grows the account past its budget is refused.
create function public.track_account_bytes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := coalesce(new.user_id, old.user_id);
  delta bigint := (case when tg_op <> 'DELETE' then pg_column_size(new) else 0 end)
                - (case when tg_op <> 'INSERT' then pg_column_size(old) else 0 end);
  total bigint;
  budget bigint;
begin
  if not exists (select 1 from auth.users u where u.id = owner) then
    return null; -- the account is being deleted
  end if;
  insert into public.account_usage (user_id, bytes) values (owner, greatest(delta, 0))
  on conflict (user_id) do update set bytes = greatest(0, public.account_usage.bytes + delta), updated_at = now()
  returning bytes into total;
  if delta > 0 then
    select value into budget from ops.limits where name = 'account_bytes';
    if budget is not null and total > budget then
      raise exception 'Cloud storage for this account is full (% of % bytes).', total, budget
        using errcode = '53400', hint = 'Delete old checkpoints or files, or keep working on this device.';
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.track_account_bytes() from public, anon, authenticated;
create trigger workspaces_usage      after insert or update or delete on public.workspaces      for each row execute function public.track_account_bytes();
create trigger checkpoints_usage     after insert or update or delete on public.checkpoints     for each row execute function public.track_account_bytes();
create trigger lab_submissions_usage after insert or update or delete on public.lab_submissions for each row execute function public.track_account_bytes();

insert into public.account_usage (user_id, bytes)
select user_id, sum(b) from (
  select w.user_id, pg_column_size(w.*)::bigint as b from public.workspaces w
  union all select c.user_id, pg_column_size(c.*) from public.checkpoints c
  union all select s.user_id, pg_column_size(s.*) from public.lab_submissions s
) used
group by user_id
on conflict (user_id) do update set bytes = excluded.bytes, updated_at = now();

-- What a learner sees in Settings: their usage and budget.
create function public.my_storage() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'bytes', coalesce((select bytes from public.account_usage where user_id = auth.uid()), 0),
    'budget', (select value from ops.limits where name = 'account_bytes')
  )
$$;
revoke all on function public.my_storage() from public, anon;
grant execute on function public.my_storage() to authenticated;
