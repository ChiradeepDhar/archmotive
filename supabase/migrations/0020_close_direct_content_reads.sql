-- Close the direct reads of exercise bodies and lab repositories (practice and Premium roadmap,
-- stage 1). Apply this only AFTER the app that reads through exercise_body() and content_module()
-- (migration 0019) is live: older apps read these tables directly.
--
-- From here, every heavy read belongs to a signed-in learner, passes the Premium check and counts
-- against the fair-use allowance. Signed-out visitors keep the public catalog (exercises, tracks,
-- concepts) and the shared kits.

drop policy "Visitors read free published content" on public.exercise_versions;
drop policy "Learners read free content, and premium content with an entitlement" on public.exercise_versions;
revoke select on public.exercise_versions from anon, authenticated;

drop policy "Kits are public" on public.content_modules;
create policy "Kits are public" on public.content_modules for select to anon, authenticated using (kind = 'kit');
