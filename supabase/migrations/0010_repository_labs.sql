-- Repository debugging labs.
--
-- A lab is an exercise of kind 'lab': an incident in a realistic repository. Its starting
-- repository is published as a content module of kind 'repo' (content-addressed, public like a
-- kit), its protected checks as the version's scenario_source, and its reference fix and editorial
-- in exercise_solutions like every other answer key. A learner's workspace for a lab stores only
-- the files they changed. Each submission is recorded with the frozen patch, its hash, the graded
-- criteria and the learner's write-up.

-- ---------------------------------------------------------------- catalog
alter table public.exercises drop constraint if exists exercises_kind_check;
alter table public.exercises add constraint exercises_kind_check check (kind in ('chapter', 'drill', 'lab'));
alter table public.exercises add column level text check (level in ('sde1', 'sde2'));
alter table public.exercises add constraint exercises_lab_level check (kind <> 'lab' or level is not null);

alter table public.content_modules drop constraint if exists content_modules_kind_check;
alter table public.content_modules add constraint content_modules_kind_check check (kind in ('kit', 'repo'));

-- ---------------------------------------------------------------- learner data
-- Lab workspaces and checkpoints are keyed "lab:<lab name>", like the exercise id.
alter table public.workspaces drop constraint if exists workspaces_key_check;
alter table public.workspaces add constraint workspaces_key_check check (key ~ '^(project|drill:[a-z0-9-]{1,48}|lab:[a-z0-9-]{1,60})$');
alter table public.checkpoints drop constraint if exists checkpoints_workspace_key_check;
alter table public.checkpoints add constraint checkpoints_workspace_key_check check (workspace_key ~ '^(project|drill:[a-z0-9-]{1,48}|lab:[a-z0-9-]{1,60})$');

create table public.lab_submissions (
  id              text        primary key check (id ~ '^sub_[a-z0-9]{6,40}$'),
  user_id         uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  lab_id          text        not null references public.exercises (id) check (lab_id ~ '^lab:[a-z0-9-]{1,60}$'),
  revision        int         not null check (revision >= 1),
  -- The submission itself: a unified diff from the lab's starting repository, and its SHA-256.
  patch           text        not null check (octet_length(patch) <= 262144),
  patch_sha256    text        not null check (patch_sha256 ~ '^[0-9a-f]{64}$'),
  verdict         text        not null check (verdict in ('passed', 'failed', 'platform_error')),
  criteria        jsonb       not null check (jsonb_typeof(criteria) = 'array' and pg_column_size(criteria) <= 32768),
  -- Reproduction, root cause, fix and validation, in the learner's words.
  writeup         jsonb       not null check (jsonb_typeof(writeup) = 'object' and pg_column_size(writeup) <= 20480),
  -- Time with the lab open and visible, measured in the browser.
  active_ms       bigint      not null check (active_ms between 0 and 864000000),
  runtime_version text        not null check (char_length(runtime_version) <= 40),
  created_at      timestamptz not null default now()
);
create index lab_submissions_owner_idx on public.lab_submissions (user_id, lab_id, created_at desc);

alter table public.lab_submissions enable row level security;
revoke all on public.lab_submissions from anon, authenticated;
grant select, insert on public.lab_submissions to authenticated;
-- Submissions are a record: their owner can add and read them, nobody can edit or remove one
-- (deleting the account removes them with it).
create policy "lab_submissions: owner reads" on public.lab_submissions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "lab_submissions: owner adds" on public.lab_submissions
  for insert to authenticated with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- solutions
-- A lab counts as solved before a reveal when the learner had a passing submission.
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
    perform pg_advisory_xact_lock(hashtextextended('solution_reveals:' || uid::text, 0));
    if (select count(*) from public.solution_reveals r
        where r.user_id = uid and r.revealed_at > now() - interval '1 day') >= 30 then
      raise exception 'daily reveal limit reached' using errcode = '54000';
    end if;
    solved := exists (
      select 1 from public.runs r where r.user_id = uid and r.mission_id = ex.id and r.verdict = 'passed'
    ) or exists (
      select 1 from public.lab_submissions s where s.user_id = uid and s.lab_id = ex.id and s.verdict = 'passed'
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
