-- Close the direct reads of exercise bodies and lab repositories (practice and Premium roadmap,
-- stage 1). Apply this only AFTER the app that reads through exercise_body() and content_module()
-- (migration 0019) is live: older apps read these tables directly.
--
-- From here, every heavy read belongs to a signed-in learner, passes the Premium check and counts
-- against the fair-use allowance. Signed-out visitors keep the public catalog (exercises, tracks,
-- concepts) and the shared kits.
--
-- The read policies have different names in different databases (0002 created one, 0004 split it
-- in two), so they are removed by what they are, not by name: every read policy for visitors or
-- learners on these two tables. The publisher's policies stay. One statement, so it applies
-- completely or not at all, and running it again changes nothing.
do $$
declare
  p record;
begin
  for p in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('exercise_versions', 'content_modules')
      and cmd = 'SELECT'
      and roles && array['anon', 'authenticated', 'public']::name[]
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;

  revoke select on public.exercise_versions from anon, authenticated;
  create policy "Kits are public" on public.content_modules for select to anon, authenticated using (kind = 'kit');
end $$;
