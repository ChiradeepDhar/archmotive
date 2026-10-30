-- Coarse analytics routes for the System Design Academy and repository labs (finding F07).
-- Only the route family is recorded: never a lesson slug, lab name, query string or anything typed.
-- analytics_record() is unchanged apart from the accepted pages: same caps, deduplication,
-- throttling and retention as migration 0008.

alter table public.analytics_visitors drop constraint if exists analytics_visitors_page_check;
alter table public.analytics_visitors add constraint analytics_visitors_page_check
  check (page in ('/', '/app', '/practice', '/settings', '/premium', '/m/:incident', '/system-design', '/lab/:lab'));
alter table public.analytics_views drop constraint if exists analytics_views_page_check;
alter table public.analytics_views add constraint analytics_views_page_check
  check (page in ('/', '/app', '/practice', '/settings', '/premium', '/m/:incident', '/system-design', '/lab/:lab'));
alter table public.analytics_daily drop constraint if exists analytics_daily_page_check;
alter table public.analytics_daily add constraint analytics_daily_page_check
  check (page in ('/', '/app', '/practice', '/settings', '/premium', '/m/:incident', '/system-design', '/lab/:lab'));

create or replace function public.analytics_record(p_visitor text, p_page text, p_event uuid, p_view boolean)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  max_events constant integer := 50000;  -- accepted events per UTC day, all browsers
  max_browsers constant integer := 1000; -- distinct browsers counted per UTC day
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
