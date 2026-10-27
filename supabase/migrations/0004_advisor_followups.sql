-- Security Advisor follow-ups for 0002 and 0003.
--
-- 1. has_premium() no longer runs with elevated rights. Signed-in learners can already read their own
--    entitlement under row-level security, so the function runs with the caller's rights. Visitors who
--    are not signed in get their own policy that never calls it, so they no longer need to execute it.
-- 2. ai_budget is closed to every API role on purpose (only ai_reserve and ai_settle, run by the coach,
--    touch it). An explicit deny policy records that intent.

create or replace function public.has_premium() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.entitlements e
    where e.user_id = (select auth.uid()) and (e.valid_until is null or e.valid_until > now())
  )
$$;

revoke all on function public.has_premium() from public, anon;
grant execute on function public.has_premium() to authenticated;

drop policy "Free content is public; premium content needs an entitlement" on public.exercise_versions;

create policy "Visitors read free published content" on public.exercise_versions
  for select to anon
  using (exists (select 1 from public.exercises e where e.id = exercise_id and e.published and not e.premium));

create policy "Learners read free content, and premium content with an entitlement" on public.exercise_versions
  for select to authenticated
  using (exists (
    select 1 from public.exercises e
    where e.id = exercise_id and e.published and (not e.premium or (select public.has_premium()))
  ));

create policy "No direct access to the AI budget" on public.ai_budget
  for all to anon, authenticated using (false) with check (false);
