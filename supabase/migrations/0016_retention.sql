-- Safe retention (findings F20, F24).
--
-- One bounded maintenance job, ops.run_retention(batch, dry_run), owned by the database and never
-- reachable from the API. It refuses to change anything unless a backup restore drill succeeded in
-- the last 36 hours (ops.backup_verified_within, migration 0012), records every run in
-- ops.retention_runs, works in small batches with lock and statement timeouts, and can be re-run
-- after a crash: each step only touches rows that are still eligible.
--
-- What it does, and only this:
--   lab submission payloads  failed or platform-error: 7 days; passed: 30 days. The patch is
--                            cleared and the per-check details are reduced to id + status. The row,
--                            its verdict, patch hash, write-up and timestamps stay, and the first
--                            pass lives in user_problem_state (migration 0015).
--   run check details        older than 14 days: the per-check list is cleared; the verdict and
--                            counts stay. (Runs are already pruned to 50 per workspace.)
--   sync tombstones          older than 90 days (a device offline longer than that may re-upload a
--                            pruned run; the server prunes it again).
--   visitor analytics        the windows of migration 0008, now on a schedule instead of only on the
--                            first visit of a day.
-- It never touches workspaces, checkpoints, progress, solution reveals, first passes or accounts.
--
-- Also: the daily visitor-analytics caps move into ops.limits and the event cap drops to 10,000, so
-- analytics alone cannot use up the free plan's Edge Function calls (end of this file).

alter table public.lab_submissions add column payload_expires_at timestamptz;
alter table public.lab_submissions add column payload_compacted_at timestamptz;
update public.lab_submissions
  set payload_expires_at = created_at + case when verdict = 'passed' then interval '30 days' else interval '7 days' end;
alter table public.lab_submissions alter column payload_expires_at set not null;
create index lab_submissions_payload_expiry_idx on public.lab_submissions (payload_expires_at) where payload_compacted_at is null;
create index runs_checks_age_idx on public.runs (server_received_at) where checks <> '[]'::jsonb;

create function public.set_payload_expiry() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.payload_expires_at := now() + case when new.verdict = 'passed' then interval '30 days' else interval '7 days' end;
  new.payload_compacted_at := null;
  return new;
end;
$$;
revoke all on function public.set_payload_expiry() from public, anon, authenticated;
create trigger lab_submissions_b_payload_expiry before insert on public.lab_submissions
  for each row execute function public.set_payload_expiry();

create function ops.run_retention(p_batch int default 300, p_dry_run boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  run_id bigint;
  tally jsonb := '{}'::jsonb; -- not named counts: that is a column of ops.retention_runs
  n bigint;
  bytes bigint;
begin
  if p_batch is null or p_batch < 1 or p_batch > 5000 then
    raise exception 'batch must be between 1 and 5000' using errcode = '22023';
  end if;
  -- One run at a time; a second caller fails fast instead of waiting.
  if not pg_try_advisory_xact_lock(hashtextextended('ops.run_retention', 0)) then
    raise exception 'retention is already running' using errcode = '55P03';
  end if;
  insert into ops.retention_runs (dry_run, status) values (p_dry_run, 'running') returning id into run_id;

  if p_dry_run then
    select count(*), coalesce(sum(octet_length(s.patch) + pg_column_size(s.criteria)), 0) into n, bytes
      from public.lab_submissions s where s.payload_expires_at < now() and s.payload_compacted_at is null;
    tally := tally || jsonb_build_object('lab_payloads', n, 'lab_payload_bytes', bytes);
    select count(*), coalesce(sum(pg_column_size(r.checks)), 0) into n, bytes
      from public.runs r where r.server_received_at < now() - interval '14 days' and r.checks <> '[]'::jsonb;
    tally := tally || jsonb_build_object('run_checks', n, 'run_check_bytes', bytes);
    select count(*) into n from public.sync_tombstones t where t.deleted_at < now() - interval '90 days';
    tally := tally || jsonb_build_object('tombstones', n);
    select count(*) into n from public.analytics_views v where v.received_at < (current_date - 1)::timestamp at time zone 'UTC';
    tally := tally || jsonb_build_object('analytics_views', n);
    select count(*) into n from public.analytics_daily d where d.day < current_date - 29;
    tally := tally || jsonb_build_object('analytics_daily', n);
    update ops.retention_runs set status = 'completed', finished_at = now(), counts = tally where id = run_id;
    return jsonb_build_object('status', 'completed', 'dry_run', true, 'counts', tally);
  end if;

  if not ops.backup_verified_within(interval '36 hours') then
    update ops.retention_runs set status = 'refused', finished_at = now(),
      detail = 'No backup restore drill succeeded in the last 36 hours; nothing was changed.' where id = run_id;
    return jsonb_build_object('status', 'refused', 'dry_run', false,
      'detail', 'No backup restore drill succeeded in the last 36 hours; nothing was changed.');
  end if;

  perform set_config('lock_timeout', '2s', true);
  perform set_config('statement_timeout', '60s', true);

  with due as (
    select s.id from public.lab_submissions s
    where s.payload_expires_at < now() and s.payload_compacted_at is null
    order by s.payload_expires_at limit p_batch for update skip locked
  )
  update public.lab_submissions s
    set patch = '',
        criteria = coalesce((select jsonb_agg(jsonb_build_object('id', c ->> 'id', 'status', c ->> 'status'))
                             from jsonb_array_elements(s.criteria) c), '[]'::jsonb),
        payload_compacted_at = now()
  from due where s.id = due.id;
  get diagnostics n = row_count;
  tally := tally || jsonb_build_object('lab_payloads', n);

  with due as (
    select r.id from public.runs r
    where r.server_received_at < now() - interval '14 days' and r.checks <> '[]'::jsonb
    order by r.server_received_at limit p_batch for update skip locked
  )
  update public.runs r set checks = '[]'::jsonb from due where r.id = due.id;
  get diagnostics n = row_count;
  tally := tally || jsonb_build_object('run_checks', n);

  delete from public.sync_tombstones t
  where (t.user_id, t.table_name, t.record_key) in (
    select x.user_id, x.table_name, x.record_key from public.sync_tombstones x
    where x.deleted_at < now() - interval '90 days' limit p_batch
  );
  get diagnostics n = row_count;
  tally := tally || jsonb_build_object('tombstones', n);

  delete from public.analytics_views v
  where v.event_id in (select x.event_id from public.analytics_views x
                       where x.received_at < (current_date - 1)::timestamp at time zone 'UTC' limit p_batch);
  get diagnostics n = row_count;
  tally := tally || jsonb_build_object('analytics_views', n);
  delete from public.analytics_daily d
  where (d.day, d.visitor_hash, d.page) in (select x.day, x.visitor_hash, x.page from public.analytics_daily x
                                            where x.day < current_date - 29 limit p_batch);
  get diagnostics n = row_count;
  tally := tally || jsonb_build_object('analytics_daily', n);
  delete from public.analytics_visitors v
  where v.visitor_hash in (select x.visitor_hash from public.analytics_visitors x
                           where x.last_seen < (current_date - 29)::timestamp at time zone 'UTC' limit p_batch);
  get diagnostics n = row_count;
  tally := tally || jsonb_build_object('analytics_visitors', n);
  delete from public.analytics_budget b where b.day < current_date - 29;
  get diagnostics n = row_count;
  tally := tally || jsonb_build_object('analytics_budget', n);

  update ops.retention_runs set status = 'completed', finished_at = now(), counts = tally where id = run_id;
  return jsonb_build_object('status', 'completed', 'dry_run', false, 'counts', tally);
end;
$$;
revoke all on function ops.run_retention(int, boolean) from public, anon, authenticated;

-- Nightly schedule, only where pg_cron is already installed (Database → Extensions → pg_cron).
-- Without it, run the job from the SQL editor or schedule it later: docs/operations/RETENTION.md.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('archmotive-retention', '23 3 * * *', 'select ops.run_retention(500, false)');
  end if;
end;
$$;

-- ---------------------------------------------------------------- visitor analytics within the free plan
-- Every visitor event is one call to the `visits` Edge Function, and the free plan includes 500,000
-- calls a month. The daily cap of migration 0008 (50,000 events) allowed about 1.5 million, so it
-- comes down to 10,000 (about 310,000 a month, leaving room for refused calls, CORS checks and
-- grading). Both caps now live in ops.limits, so a paid plan needs one update, for example
--   update ops.limits set value = 50000 where name = 'analytics_events_daily';
-- Browsers are unaffected: once the day's allowance is spent the collector answers
-- 429 {"reason":"daily"} and they stop sending until midnight UTC (migration 0014).
insert into ops.limits (name, value, note) values
  ('analytics_events_daily', 10000, 'Visitor analytics events accepted per UTC day, all browsers together. Each is one Edge Function call.'),
  ('analytics_browsers_daily', 1000, 'Distinct browsers counted by visitor analytics per UTC day.')
on conflict (name) do nothing;

-- analytics_record runs as its caller, the collector's service role, which may read the limits only.
grant usage on schema ops to service_role;
grant select on ops.limits to service_role;

-- As in migration 0014, apart from where the two daily caps come from.
create or replace function public.analytics_record(p_visitor text, p_page text, p_event uuid, p_view boolean)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  max_events constant bigint := coalesce((select value from ops.limits where name = 'analytics_events_daily'), 10000);
  max_browsers constant bigint := coalesce((select value from ops.limits where name = 'analytics_browsers_daily'), 1000);
  view_days constant integer := 2;       -- raw view events kept (today and yesterday)
  stamp timestamptz := clock_timestamp();
  today date := (stamp at time zone 'UTC')::date;
  previous public.analytics_visitors%rowtype;
  new_today boolean;
  used integer;
begin
  if p_visitor is null or p_visitor !~ '^[a-f0-9]{64}$' or p_event is null or p_view is null
    or p_page is null or p_page not in ('/', '/app', '/practice', '/settings', '/premium', '/m/:incident', '/system-design', '/lab/:lab') then
    raise exception 'Invalid analytics event' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_visitor, 0));
  if p_view and exists (select 1 from public.analytics_views where event_id = p_event) then return 'duplicate'; end if;
  select * into previous from public.analytics_visitors where visitor_hash = p_visitor;
  if previous.visitor_hash is not null then
    if not p_view and previous.last_seen > stamp - interval '20 seconds' then return 'too_fast'; end if;
    if p_view and previous.last_view > stamp - interval '1 second' then return 'too_fast'; end if;
  end if;
  if p_view and (select coalesce(sum(views), 0) from public.analytics_daily where visitor_hash = p_visitor and day = today) >= 500 then
    return 'limit';
  end if;

  -- A browser not yet counted today needs room under the daily browser limit as well.
  new_today := not exists (select 1 from public.analytics_daily where day = today and visitor_hash = p_visitor);
  insert into public.analytics_budget (day, accepted, browsers) values (today, 1, case when new_today then 1 else 0 end)
    on conflict (day) do update
      set accepted = public.analytics_budget.accepted + 1,
          browsers = public.analytics_budget.browsers + case when new_today then 1 else 0 end
      where public.analytics_budget.accepted < max_events
        and (not new_today or public.analytics_budget.browsers < max_browsers)
    returning accepted into used;
  if used is null then return 'limit'; end if;

  -- Bounded retention, performed once on the first accepted request of each UTC day.
  if used = 1 then
    delete from public.analytics_views where received_at < (today - (view_days - 1))::timestamp at time zone 'UTC';
    delete from public.analytics_daily where day < today - 29;
    delete from public.analytics_visitors where last_seen < (today - 29)::timestamp at time zone 'UTC';
    delete from public.analytics_budget where day < today - 29;
  end if;
  if p_view then
    insert into public.analytics_views (event_id, visitor_hash, page, received_at)
      values (p_event, p_visitor, p_page, stamp) on conflict (event_id) do nothing;
    if not found then return 'duplicate'; end if;
  end if;
  insert into public.analytics_visitors (visitor_hash, first_seen, last_seen, last_view, page)
    values (p_visitor, stamp, stamp, case when p_view then stamp else null end, p_page)
    on conflict (visitor_hash) do update set last_seen = stamp, page = p_page,
      last_view = case when p_view then stamp else public.analytics_visitors.last_view end;
  insert into public.analytics_daily (day, visitor_hash, page, views) values (today, p_visitor, p_page, case when p_view then 1 else 0 end)
    on conflict (day, visitor_hash, page) do update set views = public.analytics_daily.views + excluded.views;
  return 'ok';
end $$;
