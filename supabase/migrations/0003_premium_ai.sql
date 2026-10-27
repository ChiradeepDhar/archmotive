-- AfterMerge premium plan and AI coach.
--
-- Entitlements are written only by the owner (SQL editor) or, later, a payment webhook using the
-- service role. A learner can read their own entitlement and nothing else, and can never grant one.
-- The AI coach (an Edge Function using the service role) reserves the worst-case cost of each request
-- atomically before calling the model and settles the real cost afterwards, so per-user limits and a
-- global daily dollar cap hold even under concurrent requests. No prompt or code is stored: only counts.

create table public.entitlements (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  plan        text not null check (plan in ('premium')),
  source      text not null check (source in ('manual', 'pilot', 'payment')),
  valid_until timestamptz,
  note        text check (length(note) <= 200),
  updated_at  timestamptz not null default now()
);

-- One click on "I'd pay for this": the demand signal before payments exist.
create table public.premium_interest (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.ai_usage (
  user_id           uuid not null references auth.users(id) on delete cascade,
  day               date not null,
  requests          int not null default 0,
  input_tokens      bigint not null default 0,
  output_tokens     bigint not null default 0,
  cost_microusd     bigint not null default 0,
  reserved_microusd bigint not null default 0,
  last_request_at   timestamptz,
  primary key (user_id, day)
);

create table public.ai_budget (
  day               date primary key,
  cost_microusd     bigint not null default 0,
  reserved_microusd bigint not null default 0
);

-- Replaces the always-false placeholder from 0002.
create or replace function public.has_premium() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.entitlements e
    where e.user_id = (select auth.uid()) and (e.valid_until is null or e.valid_until > now())
  )
$$;

/**
 * Checks every limit and reserves the request's worst-case cost, in one transaction.
 * Returns 'ok' or the reason it was refused.
 */
create function public.ai_reserve(
  p_user uuid, p_reserve_microusd bigint, p_daily_requests int, p_monthly_requests int,
  p_daily_budget_microusd bigint, p_min_interval_ms int
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  u public.ai_usage;
  b public.ai_budget;
  month_requests int;
begin
  if not exists (select 1 from public.entitlements e where e.user_id = p_user and (e.valid_until is null or e.valid_until > now())) then
    return 'not_premium';
  end if;
  insert into public.ai_usage (user_id, day) values (p_user, today) on conflict do nothing;
  select * into u from public.ai_usage where user_id = p_user and day = today for update;
  if u.last_request_at is not null and now() - u.last_request_at < make_interval(secs => p_min_interval_ms / 1000.0) then
    return 'too_fast';
  end if;
  if u.requests >= p_daily_requests then return 'daily_limit'; end if;
  select coalesce(sum(requests), 0) into month_requests
    from public.ai_usage where user_id = p_user and day >= date_trunc('month', today)::date;
  if month_requests >= p_monthly_requests then return 'monthly_limit'; end if;
  insert into public.ai_budget (day) values (today) on conflict do nothing;
  select * into b from public.ai_budget where day = today for update;
  if b.cost_microusd + b.reserved_microusd + p_reserve_microusd > p_daily_budget_microusd then return 'budget'; end if;
  update public.ai_budget set reserved_microusd = reserved_microusd + p_reserve_microusd where day = today;
  update public.ai_usage
     set requests = requests + 1, reserved_microusd = reserved_microusd + p_reserve_microusd, last_request_at = now()
   where user_id = p_user and day = today;
  return 'ok';
end $$;

/** Releases a reservation and records what the request actually cost. */
create function public.ai_settle(
  p_user uuid, p_reserved_microusd bigint, p_input_tokens bigint, p_output_tokens bigint, p_cost_microusd bigint
) returns void
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'utc')::date;
begin
  update public.ai_budget
     set reserved_microusd = greatest(0, reserved_microusd - p_reserved_microusd), cost_microusd = cost_microusd + p_cost_microusd
   where day = today;
  update public.ai_usage
     set reserved_microusd = greatest(0, reserved_microusd - p_reserved_microusd),
         input_tokens = input_tokens + p_input_tokens, output_tokens = output_tokens + p_output_tokens,
         cost_microusd = cost_microusd + p_cost_microusd
   where user_id = p_user and day = today;
end $$;

alter table public.entitlements     enable row level security;
alter table public.premium_interest enable row level security;
alter table public.ai_usage         enable row level security;
alter table public.ai_budget        enable row level security;

revoke all on public.entitlements, public.premium_interest, public.ai_usage, public.ai_budget from anon, authenticated;
grant select on public.entitlements, public.ai_usage to authenticated;
grant select, insert on public.premium_interest to authenticated;

create policy "Learners read their own entitlement" on public.entitlements
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Learners read their own AI usage" on public.ai_usage
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Learners see their own interest" on public.premium_interest
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Learners register their own interest" on public.premium_interest
  for insert to authenticated with check ((select auth.uid()) = user_id);

revoke all on function public.ai_reserve(uuid, bigint, int, int, bigint, int) from public, anon, authenticated;
revoke all on function public.ai_settle(uuid, bigint, bigint, bigint, bigint) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    grant execute on function public.ai_reserve(uuid, bigint, int, int, bigint, int) to service_role;
    grant execute on function public.ai_settle(uuid, bigint, bigint, bigint, bigint) to service_role;
  end if;
end $$;
