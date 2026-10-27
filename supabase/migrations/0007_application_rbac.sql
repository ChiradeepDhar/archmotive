-- Application-wide RBAC. Server-managed roles replace analytics-specific membership.
begin;
create type public.app_role as enum ('learner', 'admin');
create type public.app_permission as enum ('analytics.read');

create table public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.app_role not null default 'learner'
);
create unique index application_single_admin on public.user_roles (role) where role = 'admin';
alter table public.user_roles enable row level security;
revoke all on public.user_roles from public, anon, authenticated;
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
create policy "Users read only their own application role" on public.user_roles
  for select to authenticated using (user_id = (select auth.uid()));

create table public.role_permissions (
  role public.app_role not null,
  permission public.app_permission not null,
  primary key (role, permission),
  constraint analytics_requires_admin check (permission <> 'analytics.read' or role = 'admin')
);
insert into public.role_permissions values ('admin', 'analytics.read');
alter table public.role_permissions enable row level security;
revoke all on public.role_permissions from public, anon, authenticated;
grant select on public.role_permissions to authenticated;
grant all on public.role_permissions to service_role;

create function public.current_app_role() returns public.app_role
language sql stable security invoker set search_path = '' as $$
  select case when (select auth.uid()) is null then null else
    coalesce((select r.role from public.user_roles r where r.user_id = (select auth.uid())), 'learner'::public.app_role) end
$$;
revoke all on function public.current_app_role() from public, anon, authenticated;
grant execute on function public.current_app_role() to authenticated;
create policy "Users read permissions for their own role" on public.role_permissions
  for select to authenticated using (role = (select public.current_app_role()));

create function public.has_permission(p_permission public.app_permission) returns boolean
language sql stable security invoker set search_path = '' as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.role_permissions p
    where p.role = (select public.current_app_role()) and p.permission = p_permission
  )
$$;
revoke all on function public.has_permission(public.app_permission) from public, anon, authenticated;
grant execute on function public.has_permission(public.app_permission) to authenticated;

create function public.current_access() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  return jsonb_build_object('role', public.current_app_role(), 'permissions', (
    select coalesce(jsonb_agg(p.permission order by p.permission), '[]'::jsonb)
    from public.role_permissions p where p.role = public.current_app_role()
  ));
end $$;
revoke all on function public.current_access() from public, anon, authenticated;
grant execute on function public.current_access() to authenticated;

-- Preserve an existing owner; all other authenticated accounts default to learner.
insert into public.user_roles (user_id, role) select user_id, 'admin' from public.analytics_admins;

-- Trusted bootstrap only. Email identifies the verified account once; authorization
-- subsequently uses its authenticated user ID and current database role.
create function public.set_application_admin(p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare matches uuid[]; admin_id uuid;
begin
  if p_email is null or length(trim(p_email)) = 0 or length(p_email) > 320 then
    raise exception 'A unique confirmed GitHub account is required' using errcode = '22023';
  end if;
  select array_agg(u.id) into matches from auth.users u
  where lower(u.email) = lower(trim(p_email)) and u.email_confirmed_at is not null
    and (u.raw_app_meta_data ->> 'provider' = 'github'
      or coalesce(u.raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'github');
  if coalesce(cardinality(matches), 0) <> 1 then
    raise exception 'A unique confirmed GitHub account is required' using errcode = '22023';
  end if;
  admin_id := matches[1];
  lock table public.user_roles in share row exclusive mode;
  update public.user_roles set role = 'learner' where role = 'admin' and user_id <> admin_id;
  insert into public.user_roles (user_id, role) values (admin_id, 'admin')
    on conflict (user_id) do update set role = 'admin';
  return admin_id;
end $$;
revoke all on function public.set_application_admin(text) from public, anon, authenticated;
grant execute on function public.set_application_admin(text) to service_role;

drop policy "Only analytics owners read browser activity" on public.analytics_visitors;
drop policy "Only analytics owners read page counts" on public.analytics_views;
drop policy "Only analytics owners read daily totals" on public.analytics_daily;
create policy "Analytics read permission required" on public.analytics_visitors
  for select to authenticated using ((select public.has_permission('analytics.read')));
create policy "Analytics read permission required" on public.analytics_views
  for select to authenticated using ((select public.has_permission('analytics.read')));
create policy "Analytics read permission required" on public.analytics_daily
  for select to authenticated using ((select public.has_permission('analytics.read')));

create or replace function public.analytics_summary() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  stamp timestamptz := now(); today date := (stamp at time zone 'UTC')::date; result jsonb;
begin
  if not public.has_permission('analytics.read') then raise exception 'Analytics permission required' using errcode = '42501'; end if;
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
      left join public.analytics_daily v on v.day = series.day::date group by series.day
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

drop function public.analytics_set_owner_by_email(text);
drop function public.is_analytics_admin();
drop table public.analytics_admins;
commit;
