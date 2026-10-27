-- Site analytics are separate from learner records. Only an explicitly appointed owner can
-- read them; only the visits Edge Function (service_role) can write them. No auth identity,
-- email, IP address, query string, source code or full workspace URL is recorded.
create table public.analytics_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.analytics_admins enable row level security;
revoke all on public.analytics_admins from public, anon, authenticated;
grant select on public.analytics_admins to authenticated;
grant all on public.analytics_admins to service_role;
create policy "Owners see only their own analytics membership" on public.analytics_admins
  for select to authenticated using (user_id = (select auth.uid()));

create function public.is_analytics_admin() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.analytics_admins where user_id = (select auth.uid()))
$$;
revoke all on function public.is_analytics_admin() from public, anon, authenticated;
grant execute on function public.is_analytics_admin() to authenticated;

create table public.analytics_visitors (
  visitor_hash text primary key check (visitor_hash ~ '^[a-f0-9]{64}$'),
  first_seen timestamptz not null,
  last_seen timestamptz not null,
  last_view timestamptz,
  page text not null check (page in ('/', '/app', '/practice', '/settings', '/premium', '/m/:incident'))
);
create index analytics_visitors_active on public.analytics_visitors (last_seen desc);

create table public.analytics_views (
  event_id uuid primary key,
  visitor_hash text not null check (visitor_hash ~ '^[a-f0-9]{64}$'),
  page text not null check (page in ('/', '/app', '/practice', '/settings', '/premium', '/m/:incident')),
  received_at timestamptz not null
);
create index analytics_views_time on public.analytics_views (received_at desc);
create index analytics_views_visitor on public.analytics_views (visitor_hash, received_at desc);

create table public.analytics_daily (
  day date not null,
  visitor_hash text not null check (visitor_hash ~ '^[a-f0-9]{64}$'),
  page text not null check (page in ('/', '/app', '/practice', '/settings', '/premium', '/m/:incident')),
  views integer not null check (views between 0 and 500),
  primary key (day, visitor_hash, page)
);

create table public.analytics_budget (
  day date primary key,
  accepted integer not null check (accepted between 1 and 100000)
);

alter table public.analytics_visitors enable row level security;
alter table public.analytics_views enable row level security;
alter table public.analytics_daily enable row level security;
alter table public.analytics_budget enable row level security;
revoke all on public.analytics_visitors, public.analytics_views, public.analytics_daily, public.analytics_budget from public, anon, authenticated;
grant select on public.analytics_visitors, public.analytics_views, public.analytics_daily to authenticated;
grant all on public.analytics_visitors, public.analytics_views, public.analytics_daily, public.analytics_budget to service_role;
create policy "Only analytics owners read browser activity" on public.analytics_visitors
  for select to authenticated using ((select public.is_analytics_admin()));
create policy "Only analytics owners read page counts" on public.analytics_views
  for select to authenticated using ((select public.is_analytics_admin()));
create policy "Only analytics owners read daily totals" on public.analytics_daily
  for select to authenticated using ((select public.is_analytics_admin()));
create policy "No direct access to the analytics budget" on public.analytics_budget
  for all to anon, authenticated using (false) with check (false);

-- Called only by visits. All times are generated here. An event ID makes view retries
-- idempotent; heartbeats update presence without adding page views. Browser identifiers
-- are HMACed with a server-only secret before this function receives them.
create function public.analytics_record(p_visitor text, p_page text, p_event uuid, p_view boolean)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  stamp timestamptz := clock_timestamp();
  today date := (stamp at time zone 'UTC')::date;
  previous public.analytics_visitors%rowtype;
  used integer;
begin
  if p_visitor is null or p_visitor !~ '^[a-f0-9]{64}$' or p_event is null or p_view is null
    or p_page is null or p_page not in ('/', '/app', '/practice', '/settings', '/premium', '/m/:incident') then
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
  insert into public.analytics_budget (day, accepted) values (today, 1)
    on conflict (day) do update set accepted = public.analytics_budget.accepted + 1
    where public.analytics_budget.accepted < 100000 returning accepted into used;
  if used is null then return 'limit'; end if;

  -- Bounded retention, performed once on the first accepted request of each UTC day.
  if used = 1 then
    delete from public.analytics_views where received_at < (today - 29)::timestamp at time zone 'UTC';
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
revoke all on function public.analytics_record(text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.analytics_record(text, text, uuid, boolean) to service_role;

-- Runs under the authenticated caller's RLS. Ordinary learners cannot fetch a report,
-- even by bypassing the frontend. No elevated, client-callable reporting function.
create function public.analytics_summary() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  stamp timestamptz := now();
  today date := (stamp at time zone 'UTC')::date;
  result jsonb;
begin
  if not public.is_analytics_admin() then raise exception 'Analytics owner access required' using errcode = '42501'; end if;
  select jsonb_build_object(
    'generatedAt', stamp,
    'activeNow', (select count(*) from public.analytics_visitors where last_seen >= stamp - interval '5 minutes'),
    'uniqueToday', count(distinct visitor_hash) filter (where day = today),
    'unique7Days', count(distinct visitor_hash) filter (where day >= today - 6),
    'unique30Days', count(distinct visitor_hash),
    'pageViewsToday', coalesce(sum(views) filter (where day = today), 0)
  ) into result from public.analytics_daily where day >= today - 29;
  return result || jsonb_build_object(
    'days', (select coalesce(jsonb_agg(d order by d.day), '[]'::jsonb) from (
      select to_char(series.day, 'YYYY-MM-DD') as day, count(distinct v.visitor_hash) as visitors, coalesce(sum(v.views), 0) as views
      from generate_series((today - 6)::timestamp, today::timestamp, interval '1 day') series(day)
      left join public.analytics_daily v on v.day = series.day::date
      group by series.day
    ) d),
    'pages', (select coalesce(jsonb_agg(p order by p.views desc, p.page), '[]'::jsonb) from (
      select page, sum(views) as views, count(distinct visitor_hash) as visitors
      from public.analytics_daily where day = today group by page
    ) p),
    'activePages', (select coalesce(jsonb_agg(p order by p.visitors desc, p.page), '[]'::jsonb) from (
      select page, count(*) as visitors from public.analytics_visitors
      where last_seen >= stamp - interval '5 minutes' group by page
    ) p)
  );
end $$;
revoke all on function public.analytics_summary() from public, anon, authenticated;
grant execute on function public.analytics_summary() to authenticated;
