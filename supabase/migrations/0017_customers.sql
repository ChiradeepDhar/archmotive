-- Customer administration (findings F23, F14).
--
-- Identity stays Supabase's: auth.users.id is the customer key and is never replaced. This adds a
-- minimal private profile per account, an owner-only customer read model behind the customers.read
-- permission (admin only, like analytics.read), and an audit log of every customer lookup.
-- Nothing here is reachable by visitors; a learner sees only their own profile.

-- ---------------------------------------------------------------- permission
insert into public.role_permissions (role, permission) values ('admin', 'customers.read') on conflict do nothing;
alter table public.role_permissions add constraint customers_requires_admin
  check (permission not in ('customers.read', 'ops.manage') or role = 'admin');

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  user_id        uuid        primary key references auth.users (id) on delete cascade,
  display_name   text        check (char_length(display_name) <= 80),
  created_at     timestamptz not null default now(),
  -- Coarse: updated at most every 5 minutes, from the server clock, on sign-in and sync.
  last_active_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
create policy "profiles: owner reads" on public.profiles for select to authenticated using ((select auth.uid()) = user_id);

-- Existing accounts, without changing any id.
insert into public.profiles (user_id, display_name, created_at, last_active_at)
select u.id,
       left(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'), 80),
       coalesce(u.created_at, now()),
       coalesce(u.last_sign_in_at, u.created_at, now())
from auth.users u
on conflict (user_id) do nothing;

-- Called by the app at sign-in and after a sync. Idempotent, and cheap when called often: it writes
-- only when the profile is missing or last activity is more than 5 minutes old. Not a sign-up
-- trigger, so it can never block registration.
create function public.touch_profile() returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in required' using errcode = '28000';
  end if;
  insert into public.profiles (user_id, display_name)
  select u.id, left(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'), 80)
  from auth.users u where u.id = uid
  on conflict (user_id) do update set last_active_at = now()
    where public.profiles.last_active_at < now() - interval '5 minutes';
end;
$$;
revoke all on function public.touch_profile() from public, anon;
grant execute on function public.touch_profile() to authenticated;

-- ---------------------------------------------------------------- audit log
create table public.admin_audit_log (
  id     bigint      generated always as identity primary key,
  actor  uuid        not null,
  action text        not null check (action in ('customers.list', 'customers.read')),
  -- What was looked at, never the search text itself (it may be an email address).
  detail jsonb       not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 2048),
  at     timestamptz not null default now()
);
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from public, anon, authenticated;

-- ---------------------------------------------------------------- customer read model
-- One page of customers, newest first, keyed by (joined, id) so pages are stable while people sign up.
create function public.admin_customers(p_query text default null, p_after_joined timestamptz default null, p_after_id uuid default null, p_limit int default 25)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  lim int := least(greatest(coalesce(p_limit, 25), 1), 50);
  q text := nullif(btrim(coalesce(p_query, '')), '');
  rows jsonb;
begin
  if not public.has_permission('customers.read') then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(c order by c.joined desc, c.id desc), '[]'::jsonb) into rows from (
    select u.id,
           u.email,
           coalesce(u.created_at, p.created_at) as joined,
           u.last_sign_in_at as last_sign_in,
           p.last_active_at as last_active,
           p.display_name,
           coalesce(u.raw_app_meta_data -> 'providers', '[]'::jsonb) as providers,
           exists (select 1 from public.entitlements e where e.user_id = u.id and (e.valid_until is null or e.valid_until > now())) as premium,
           coalesce((select (pr.data ->> 'xp')::int from public.progress pr where pr.user_id = u.id), 0) as xp,
           (select count(*) from public.user_problem_state s where s.user_id = u.id) as solved,
           coalesce((select a.bytes from public.account_usage a where a.user_id = u.id), 0) as storage_bytes
    from auth.users u
    left join public.profiles p on p.user_id = u.id
    where (q is null or u.email ilike '%' || q || '%' or p.display_name ilike '%' || q || '%')
      and (p_after_joined is null or (coalesce(u.created_at, p.created_at), u.id) < (p_after_joined, p_after_id))
    order by coalesce(u.created_at, p.created_at) desc, u.id desc
    limit lim
  ) c;
  insert into public.admin_audit_log (actor, action, detail)
  values (auth.uid(), 'customers.list', jsonb_build_object('searched', q is not null, 'rows', jsonb_array_length(rows), 'page', p_after_id is not null));
  return rows;
end;
$$;
revoke all on function public.admin_customers(text, timestamptz, uuid, int) from public, anon;
grant execute on function public.admin_customers(text, timestamptz, uuid, int) to authenticated;

-- One customer, with what support needs and nothing more (no code, notes or answers).
create function public.admin_customer(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if not public.has_permission('customers.read') then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', u.id,
    'email', u.email,
    'joined', coalesce(u.created_at, p.created_at),
    'last_sign_in', u.last_sign_in_at,
    'last_active', p.last_active_at,
    'display_name', p.display_name,
    'providers', coalesce(u.raw_app_meta_data -> 'providers', '[]'::jsonb),
    'role', coalesce((select r.role::text from public.user_roles r where r.user_id = u.id), 'learner'),
    'entitlement', (select jsonb_build_object('plan', e.plan, 'source', e.source, 'valid_until', e.valid_until)
                    from public.entitlements e where e.user_id = u.id),
    'xp', coalesce((select (pr.data ->> 'xp')::int from public.progress pr where pr.user_id = u.id), 0),
    'solved', (select count(*) from public.user_problem_state s where s.user_id = u.id),
    'reveals', (select count(*) from public.solution_reveals r where r.user_id = u.id),
    'lab_submissions', (select count(*) from public.lab_submissions s where s.user_id = u.id),
    'workspaces', (select count(*) from public.workspaces w where w.user_id = u.id),
    'storage_bytes', coalesce((select a.bytes from public.account_usage a where a.user_id = u.id), 0)
  ) into result
  from auth.users u left join public.profiles p on p.user_id = u.id
  where u.id = p_user;
  if result is null then
    raise exception 'No such customer' using errcode = 'P0002';
  end if;
  insert into public.admin_audit_log (actor, action, detail) values (auth.uid(), 'customers.read', jsonb_build_object('customer', p_user));
  return result;
end;
$$;
revoke all on function public.admin_customer(uuid) from public, anon;
grant execute on function public.admin_customer(uuid) to authenticated;
