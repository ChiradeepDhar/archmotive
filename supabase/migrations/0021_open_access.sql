-- Open access: a temporary switch that opens every Premium lesson and practice item to every
-- signed-in learner, for a launch period, and closes them again without a deploy.
--
-- Applying this migration changes nothing: the switch starts off. The owner turns it on, and later
-- off, with one statement in the SQL editor:
--
--   update public.site_flags set enabled = true,  updated_at = now() where name = 'open_access';
--   update public.site_flags set enabled = false, updated_at = now() where name = 'open_access';
--
-- While it is on:
--   * has_premium() is true for every signed-in learner, so exercise_body(), content_module() and
--     academy_asset() (migration 0019) serve Premium bodies, lab repositories and lessons to them;
--   * reveal_solution() follows has_premium() too (it used its own entitlement check until now);
--   * the site reads the same row and drops its locks, keeping Premium labelled as Premium.
-- What does not change: sign-in is still needed (as for free content), the fair-use allowances
-- still count every load, entitlements are untouched, and the AI coach still needs a real
-- entitlement, because every coach request costs money.

create table public.site_flags (
  name       text        primary key check (name ~ '^[a-z_]{1,40}$'),
  enabled    boolean     not null default false,
  note       text        not null,
  updated_at timestamptz not null default now()
);
alter table public.site_flags enable row level security;
revoke all on public.site_flags from public, anon, authenticated;
-- Public on purpose: the site reads the switch before anyone signs in. Nobody writes through the API.
grant select on public.site_flags to anon, authenticated;
create policy "Site flags are public" on public.site_flags for select to anon, authenticated using (true);

insert into public.site_flags (name, enabled, note) values
  ('open_access', false, 'Temporary: when on, every signed-in learner can open Premium lessons and practice (migration 0021). The AI coach stays Premium.');

-- As in 0004, plus the switch. Still runs with the caller's rights: site_flags is readable by both
-- API roles, and entitlements by their owner.
create or replace function public.has_premium() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.site_flags f where f.name = 'open_access' and f.enabled)
      or exists (
        select 1 from public.entitlements e
        where e.user_id = (select auth.uid()) and (e.valid_until is null or e.valid_until > now())
      )
$$;
revoke all on function public.has_premium() from public, anon;
grant execute on function public.has_premium() to authenticated;

-- As in 0015, except that the Premium check is has_premium(), so it follows the switch.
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
  if ex.premium and not public.has_premium() then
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
