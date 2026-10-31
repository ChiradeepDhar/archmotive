-- Katas: short design exercises in TypeScript, JavaScript and Python (readiness stage 7).
--
-- A kata is an exercise of kind 'kata'. Its public part (prompt, class API, starters per language
-- and the visible language-neutral scenarios) is a content module of kind 'kata', public like a kit.
-- Its reference solutions stay in exercise_solutions like every answer key; its hidden scenarios are
-- published separately, for server grading only (migration 0019). Learners' drafts sync like other
-- workspaces under "kata:<name>".

alter table public.exercises drop constraint if exists exercises_kind_check;
alter table public.exercises add constraint exercises_kind_check check (kind in ('chapter', 'drill', 'lab', 'kata'));

alter table public.content_modules drop constraint if exists content_modules_kind_check;
alter table public.content_modules add constraint content_modules_kind_check check (kind in ('kit', 'repo', 'kata'));

alter table public.workspaces drop constraint if exists workspaces_key_check;
alter table public.workspaces add constraint workspaces_key_check
  check (key ~ '^(project|drill:[a-z0-9-]{1,48}|lab:[a-z0-9-]{1,60}|academy:[a-z0-9-]{1,64}|kata:[a-z0-9-]{1,60})$');
alter table public.checkpoints drop constraint if exists checkpoints_workspace_key_check;
alter table public.checkpoints add constraint checkpoints_workspace_key_check
  check (workspace_key ~ '^(project|drill:[a-z0-9-]{1,48}|lab:[a-z0-9-]{1,60}|kata:[a-z0-9-]{1,60})$');
