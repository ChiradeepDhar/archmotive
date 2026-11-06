# Content architecture: exercises as data

Exercises are not part of the app. They live in the private repository **`aftermerge-content`**, are validated in
CI, published to a database registry, and fetched by the browser when a learner opens one. The app ships only the
engine, the pages and the incident replay. A new exercise, or a fix to one, needs no app release.

```
aftermerge-content (private)                 Supabase (free tier)                     Browser
  tracks/<track>/kit/        CI: typecheck      content_modules  (kits, by hash)  ──►   IndexedDB cache
  tracks/<track>/<exercise>/   validate in      exercises        (catalog)        ──►   Practice, dashboard, progress
    exercise.json              QuickJS, build   exercise_versions (append-only)   ──►   Worker: judge + learner sandbox
    scenario.ts                registry         exercise_solutions (server only)  ──►   coach Edge Function only
    starter/, solutions/     publish (main) ──► via content_publisher role
```

## Layers

| Layer | Lives in | Changes when |
| --- | --- | --- |
| **Engine**: simulator, runner, judge, grading rules, replay | app repo, `src/engine` | a new kind of world is needed (rare) |
| **Track kit**: fixtures, the check library, replay gauges | content repo, `tracks/<track>/kit` | a track gains a new kind of check |
| **Exercise**: brief, hints, starter code, scenario, checks | content repo, one folder each | every day |

## How an exercise runs

1. The catalog row says which revision is current. The app loads that revision once and caches it forever in
   IndexedDB, because revisions are immutable. The track kit is cached by its SHA-256 hash, verified before use.
2. In the Worker, the **judge** (its own QuickJS runtime) builds the scenario for the seed. The learner's code runs
   in a second, separate QuickJS runtime. The judge then grades the trace and computes replay gauges.
3. The two runtimes only exchange JSON. Learner code cannot see the checks; content code cannot see the page.

The judge path is proven identical to the former in-app path: the content repo's `golden.json` records every
build and grade (21 scenarios, 10 seeds, 622 grades) and CI requires an exact match.

## Data model (`supabase/migrations/0002_content_registry.sql`)

- `exercises`: the catalog, with a full-text `search` column, concepts, difficulty, premium flag and current
  revision. Readable by anyone when published.
- `exercise_versions`: append-only revisions, so a saved run can always be re-graded against its exact scenario.
  Since migration 0020 no browser reads it directly: bodies come through `exercise_body(id, revision)` (migration
  0019), which needs a signed-in learner, `has_premium()` for Premium exercises, and counts a fair-use load.
- `content_modules`: content-addressed. Kits are public; a lab repository comes through `content_module(hash)`,
  under the same rules as its exercise.
- `exercise_solutions`: answer keys. No browser can read them (no grants at all); only the coach function does.
- `content_publisher`: the CI role. It can add content and move catalog pointers, but cannot rewrite or delete a
  revision, and has no access to learner data. All of this is tested in `tests/db/content-rls.test.ts`.
- **Open access (migration 0021):** a temporary switch, the `open_access` row of `site_flags`. While it is on,
  `has_premium()` is true for every signed-in learner, so Premium exercises, lab repositories, lessons and
  solutions open to them, and the site drops its locks while still labelling Premium as "Premium · free for now".
  Sign-in, fair use and the AI coach's entitlement check do not change, and no entitlement is written, so turning
  it off restores Premium exactly. The owner flips it in the SQL editor; nothing needs a deploy:

  ```sql
  update public.site_flags set enabled = true,  updated_at = now() where name = 'open_access';  -- open
  update public.site_flags set enabled = false, updated_at = now() where name = 'open_access';  -- revert
  ```

  The site reads the switch once per page load, so open tabs follow it on their next load. Tested in
  `tests/db/open-access.test.ts` and `tests/app/open-access.test.ts`. Preview it locally with
  `VITE_PREVIEW_PLAN=open`.

## Scaling, and the cost of growth

- **Thousands of exercises.** The catalog is a few hundred bytes per exercise. The app pages through it (1,000 rows
  per request), caches it, and filters, searches and sorts in the browser, so Practice is instant and works
  offline. When the catalog outgrows the browser (tens of thousands), switch Practice to server-side search on the
  indexed `search` column; the index is already there.
- **Egress.** Each exercise is downloaded once per device (about 10 to 30 KB) and each kit once per track. The free
  tier's 5 GB of monthly egress covers well over 100,000 first opens.
- **Database size.** About 30 KB per revision. 500 MB holds well over 10,000 revisions.
- **Fair use (migration 0019):** every signed-in learner has daily and per-minute allowances for saves, runs,
  checkpoints, lab submissions and content loads, and the site has a daily write ceiling. The values are rows in
  `ops.limits`, changeable without a deploy. A refusal is SQLSTATE 54000 with a `retry_after` hint: sync keeps the
  change on the device and retries then.

## Local development

- `VITE_CONTENT_SOURCE=local npm run dev` reads `../aftermerge-content/dist/registry.json` (run `npm test` there to
  build it) through a dev-only middleware that strips answer keys. Production builds never use it.
- App tests use a small fixture exercise (`tests/fixtures/sample-exercise`), never the private curriculum.

## Going live (owner steps)

1. In `aftermerge-content`, add the secret **`ENGINE_REPO_TOKEN`**: a fine-grained GitHub token with *Contents:
   read-only* on `ChiradeepDhar/aftermerge` only.
2. Run `0002_content_registry.sql` and `0003_premium_ai.sql` in the Supabase SQL editor (see
   `docs/SUPABASE_SETUP.md`), then set the publisher's password and add **`CONTENT_DB_URL`** to `aftermerge-content`.
3. Push to `aftermerge-content` `main` (or re-run its workflow): CI validates and publishes.
4. Merge the app's `content-registry` branch. CI refuses to deploy production until the registry has exercises.
