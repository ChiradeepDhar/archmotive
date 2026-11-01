-- Premium lessons and practice, and fair use (practice and Premium roadmap, stage 1).
--
-- Additive only: the app that is live when this is applied keeps working. Migration 0020 closes the
-- old direct reads of exercise bodies and lab repositories once the app that uses the functions
-- below is deployed.
--
-- 1. Fair use. Running code costs nothing (it runs in the learner's browser); what costs is what
--    reaches the database. Every signed-in learner, free or Premium, gets generous daily and
--    per-minute allowances for drafts, runs, checkpoints, lab submissions and content loads, and the
--    whole site gets a daily write ceiling. Values live in ops.limits. A refusal is SQLSTATE 54000
--    with a hint "retry_after=<seconds>"; the app keeps the change on the device and retries then.
-- 2. Exercise bodies and lab repositories are served by exercise_body() and content_module(): they
--    need a signed-in learner, an entitlement for Premium content, and count as content loads.
-- 3. Premium lessons. Whether a lesson is Premium belongs to a release (academy_releases
--    .premium_hashes), not to its content-addressed asset, so moving a lesson between free and
--    Premium is just a new release. academy_asset() follows the latest activated release that
--    contains the asset.

-- ---------------------------------------------------------------- 1. fair use
insert into ops.limits (name, value, note) values
  ('quota_drafts_daily', 3000, 'Fair use: workspace and progress saves per learner per UTC day.'),
  ('quota_drafts_minute', 120, 'Fair use: workspace and progress saves per learner per minute.'),
  ('quota_runs_daily', 1000, 'Fair use: runs recorded per learner per UTC day.'),
  ('quota_runs_minute', 60, 'Fair use: runs recorded per learner per minute.'),
  ('quota_checkpoints_daily', 300, 'Fair use: checkpoints saved per learner per UTC day.'),
  ('quota_checkpoints_minute', 20, 'Fair use: checkpoints saved per learner per minute.'),
  ('quota_lab_submissions_daily', 200, 'Fair use: lab submissions per learner per UTC day.'),
  ('quota_lab_submissions_minute', 10, 'Fair use: lab submissions per learner per minute.'),
  ('quota_loads_daily', 2000, 'Fair use: exercise, lab and lesson loads per learner per UTC day.'),
  ('quota_loads_minute', 120, 'Fair use: exercise, lab and lesson loads per learner per minute.'),
  ('quota_site_writes_daily', 300000, 'Fair use: learner writes for the whole site per UTC day. Above it, cloud saving pauses until midnight UTC.')
on conflict (name) do nothing;

create table ops.quota_usage (
  user_id     uuid        not null,
  bucket      text        not null check (bucket in ('drafts', 'runs', 'checkpoints', 'lab_submissions', 'loads')),
  day         date        not null,
  used        integer     not null default 0 check (used >= 0),
  minute      timestamptz not null,
  minute_used integer     not null default 0 check (minute_used >= 0),
  primary key (user_id, bucket, day)
);
create table ops.quota_site (
  day    date   primary key,
  writes bigint not null default 0 check (writes >= 0)
);
revoke all on ops.quota_usage, ops.quota_site from public, anon, authenticated;
-- The ops schema is already closed to the API (migration 0012). Row-level security with no policies
-- is a second lock; the security-definer functions below own these tables and are not affected.
alter table ops.quota_usage enable row level security;
alter table ops.quota_site enable row level security;

-- Counts one use of a bucket for a learner, or refuses with 54000. A refusal rolls back its own
-- increment, so the counters never pass the limits.
create function ops.take_quota(p_user uuid, p_bucket text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  stamp       timestamptz := clock_timestamp();
  today       date := (stamp at time zone 'UTC')::date;
  this_minute timestamptz := date_trunc('minute', stamp);
  per_day     bigint := coalesce((select value from ops.limits where name = 'quota_' || p_bucket || '_daily'), 1000000);
  per_minute  bigint := coalesce((select value from ops.limits where name = 'quota_' || p_bucket || '_minute'), 1000000);
  until_tomorrow int := ceil(extract(epoch from ((today + 1)::timestamp at time zone 'UTC' - stamp)))::int;
  u           ops.quota_usage;
  site        bigint;
begin
  insert into ops.quota_usage as q (user_id, bucket, day, used, minute, minute_used)
  values (p_user, p_bucket, today, 1, this_minute, 1)
  on conflict (user_id, bucket, day) do update
    set used = q.used + 1,
        minute_used = case when q.minute = this_minute then q.minute_used + 1 else 1 end,
        minute = this_minute
  returning * into u;
  if u.used > per_day then
    raise exception 'Daily fair-use limit reached (%).', p_bucket
      using errcode = '54000', hint = 'retry_after=' || until_tomorrow;
  end if;
  if u.minute_used > per_minute then
    raise exception 'Too many requests this minute (%).', p_bucket
      using errcode = '54000', hint = 'retry_after=' || greatest(1, ceil(extract(epoch from (this_minute + interval '1 minute' - stamp)))::int);
  end if;
  if p_bucket <> 'loads' then
    insert into ops.quota_site as s (day, writes) values (today, 1)
    on conflict (day) do update set writes = s.writes + 1
    returning writes into site;
    if site > coalesce((select value from ops.limits where name = 'quota_site_writes_daily'), 300000) then
      raise exception 'Cloud saving is paused for today.'
        using errcode = '54000', hint = 'retry_after=' || until_tomorrow;
    end if;
  end if;
end;
$$;
revoke all on function ops.take_quota(uuid, text) from public, anon, authenticated;

-- Learners' own writes through the API count; migrations, jobs and the service role (no auth.uid())
-- do not. Named "a_" so it runs before the receipt stamp (0015): a refused write takes no sequence.
create function public.enforce_fair_use() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is not null then
    perform ops.take_quota(uid, tg_argv[0]);
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_fair_use() from public, anon, authenticated;

create trigger workspaces_a_fair_use      before insert or update on public.workspaces      for each row execute function public.enforce_fair_use('drafts');
create trigger progress_a_fair_use        before insert or update on public.progress        for each row execute function public.enforce_fair_use('drafts');
create trigger checkpoints_a_fair_use     before insert or update on public.checkpoints     for each row execute function public.enforce_fair_use('checkpoints');
create trigger runs_a_fair_use            before insert or update on public.runs            for each row execute function public.enforce_fair_use('runs');
create trigger lab_submissions_a_fair_use before insert or update on public.lab_submissions for each row execute function public.enforce_fair_use('lab_submissions');

-- Old counters go: per-learner rows after 2 days, site totals after 30.
create function ops.prune_quota() returns void
language sql security definer set search_path = '' as $$
  delete from ops.quota_usage where day < (now() at time zone 'UTC')::date - 2;
  delete from ops.quota_site where day < (now() at time zone 'UTC')::date - 30;
$$;
revoke all on function ops.prune_quota() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('archmotive-quota-prune', '29 3 * * *', 'select ops.prune_quota()');
  end if;
end;
$$;

-- ---------------------------------------------------------------- 2. exercise bodies and repositories
-- One exercise revision, for a signed-in learner: Premium exercises need an entitlement.
create function public.exercise_body(p_id text, p_revision int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  ex  public.exercises;
  v   public.exercise_versions;
begin
  if uid is null then
    raise exception 'Sign in to open exercises.' using errcode = '28000';
  end if;
  select * into ex from public.exercises where id = p_id and published;
  if ex.id is null then
    raise exception 'unknown exercise' using errcode = 'P0002';
  end if;
  if ex.premium and not public.has_premium() then
    raise exception 'premium exercise' using errcode = '42501';
  end if;
  select * into v from public.exercise_versions where exercise_id = p_id and revision = p_revision;
  if v.exercise_id is null then
    raise exception 'unknown exercise revision' using errcode = 'P0002';
  end if;
  perform ops.take_quota(uid, 'loads');
  return jsonb_build_object(
    'exercise_id', v.exercise_id,
    'revision', v.revision,
    'kit_hash', v.kit_hash,
    'body', v.body,
    'scenario_source', v.scenario_source
  );
end;
$$;
revoke all on function public.exercise_body(text, int) from public, anon;
grant execute on function public.exercise_body(text, int) to authenticated;

-- A content module by hash. Kits are shared scenario code and stay public; a lab repository (or any
-- other kind) is served only to a learner who may open an exercise that uses it.
create function public.content_module(p_hash text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  m   public.content_modules;
begin
  if uid is null then
    raise exception 'Sign in to open exercises.' using errcode = '28000';
  end if;
  select * into m from public.content_modules where hash = p_hash;
  if m.hash is null then
    raise exception 'unknown module' using errcode = 'P0002';
  end if;
  if m.kind <> 'kit' and not exists (
    select 1 from public.exercise_versions v join public.exercises e on e.id = v.exercise_id
    where v.kit_hash = p_hash and e.published and (not e.premium or public.has_premium())
  ) then
    raise exception 'premium content' using errcode = '42501';
  end if;
  perform ops.take_quota(uid, 'loads');
  return m.source;
end;
$$;
revoke all on function public.content_module(text) from public, anon;
grant execute on function public.content_module(text) to authenticated;

-- ---------------------------------------------------------------- 3. Premium lessons
alter table public.academy_releases add column premium_hashes text[] not null default '{}'
  check (premium_hashes <@ asset_hashes);

-- As in 0013, plus: a Premium asset needs an entitlement, and every read counts as a content load.
create or replace function public.academy_asset(p_sha256 text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  b   text;
begin
  if uid is null then
    raise exception 'Sign in to read the full lesson.' using errcode = '28000';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'unknown academy content' using errcode = 'P0002';
  end if;
  select a.body into b
  from public.academy_assets a
  where a.sha256 = p_sha256
    and exists (
      select 1 from public.academy_releases r
      where r.asset_hashes @> array[p_sha256]
        and r.activated_at is not null
        and (r.retired_at is null or r.retired_at > now() - interval '30 days')
    );
  if b is null then
    raise exception 'unknown academy content' using errcode = 'P0002';
  end if;
  if coalesce((
       select r.premium_hashes @> array[p_sha256] from public.academy_releases r
       where r.asset_hashes @> array[p_sha256] and r.activated_at is not null
       order by r.activated_at desc limit 1
     ), false)
     and not public.has_premium() then
    raise exception 'Premium lesson' using errcode = '42501';
  end if;
  perform ops.take_quota(uid, 'loads');
  return b;
end;
$$;
revoke all on function public.academy_asset(text) from public, anon;
grant execute on function public.academy_asset(text) to authenticated;
