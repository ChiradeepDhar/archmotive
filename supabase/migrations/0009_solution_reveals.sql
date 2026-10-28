-- Solutions on request, with a points forfeit.
--
-- A signed-in learner may reveal an exercise's solution at any time. Revealing it before solving
-- means the exercise awards no points, ever. The reveal is recorded here, on the server, so the
-- rule cannot be undone by clearing the browser, and a future leaderboard can trust it.
-- Answer keys still never sit in a table browsers can read: reveal_solution() is the only path.

-- The editorial: approach, root cause, traps and trade-offs. Written in the content repo and kept
-- current by the publisher without minting a new revision.
alter table public.exercise_solutions
  add column editorial text check (octet_length(editorial) <= 20480);
grant update (editorial) on public.exercise_solutions to content_publisher;
create policy "Publisher revises editorials" on public.exercise_solutions
  for update to content_publisher using (true) with check (true);

create table public.solution_reveals (
  user_id       uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  exercise_id   text        not null references public.exercises (id),
  revision      int         not null check (revision >= 1),
  -- Whether the learner had already passed when they first looked. Only an unsolved reveal costs points.
  solved_before boolean     not null,
  revealed_at   timestamptz not null default now(),
  primary key (user_id, exercise_id)
);
create index solution_reveals_daily_idx on public.solution_reveals (user_id, revealed_at desc);

alter table public.solution_reveals enable row level security;
revoke all on public.solution_reveals from anon, authenticated;
grant select on public.solution_reveals to authenticated;
-- No insert, update or delete for browsers: a reveal is written only by reveal_solution() and never erased.
create policy "solution_reveals: owner reads" on public.solution_reveals
  for select to authenticated using ((select auth.uid()) = user_id);

/**
 * Records the caller's reveal (once) and returns the solution for the exercise's current revision:
 * { revision, editorial, reference, alternative, solvedBefore, revealedAt }.
 * At most 30 new reveals per user per day, which slows scraping of the answer keys; looking again
 * at a solution already revealed is always allowed.
 */
create function public.reveal_solution(p_exercise_id text) returns jsonb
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
    -- Serialise this user's reveals so two tabs cannot both slip under the daily limit.
    perform pg_advisory_xact_lock(hashtextextended('solution_reveals:' || uid::text, 0));
    if (select count(*) from public.solution_reveals r
        where r.user_id = uid and r.revealed_at > now() - interval '1 day') >= 30 then
      raise exception 'daily reveal limit reached' using errcode = '54000';
    end if;
    solved := exists (
      select 1 from public.runs r where r.user_id = uid and r.mission_id = ex.id and r.verdict = 'passed'
    );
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
