# Production readiness: progress

Tracks the findings in `ARCHMOTIVE_PRODUCTION_READINESS_AND_COST_ANALYSIS.md` (audit of app
`900140d`, content `de91efd`).

**Statuses:**

| Status | Meaning |
|---|---|
| **Planned** | Not started. |
| **Local ✓** | Implemented and tested in the repository: unit, database and browser tests on a local build. |
| **Merged** | On `main` and deployed by CI. |
| **Deployed ✓** | Checked on the live site or the production database after deploy. |
| **Owner** | Waiting on an owner action (migration, secret, confirmation). |

**What is not claimed:**
- No capacity figure (for example 10,000 users) is claimed anywhere without a recorded load test
  (stage 9, `docs/CAPACITY.md`).
- ₹0: no paid service or plan upgrade is part of this work.

## Deployed checks

Checks on the live site and production after each merge, newest first (2026).

| Date | Release | Check | Result |
|---|---|---|---|
| 31 Oct | `e30d3ed`: stage 7 (#25), migration 0018; content #12 | Live site after deploy | `release.json` reports commit `e30d3ed` and migration `0018_katas`. On `main`, tests, the Cloudflare deploy, the smoke job (including the Python runner's headers) and the security scan passed. Content was re-pinned to `e30d3ed` and the three katas were published; the owner's screenshots on 1 Nov show them listed in Practice. A signed-in run in each language was not recorded. On 1 Nov the owner retired the Katas section (practice and Premium roadmap, stage 1). |
| 31 Oct | `a0b22f7`: stage 6 (#24) | Live site after deploy | The live stylesheet carries the design tokens (`--am-radius-sm: 6px`, `--am-radius-md: 10px`, `--am-shadow-2`, `--am-focus`, `--am-duration-fast`) and the global `:focus-visible` rule. The homepage animation runs, including with reduced motion; Practice lists 15 items; a lesson preview loads from `archmotive-academy.pages.dev`. |
| 31 Oct | `813df39`: stage 5 (#23), migration 0017 | Owner pages, signed in as the admin | The owner was assigned with `set_application_admin` (GitHub-linked account). Analytics shows the 10,000-event cap. Customers lists the account with join date, activity, access, XP and storage. Anonymous calls to `admin_customers` are refused (401). |
| 31 Oct | Content #16, app variable `ACADEMY_CONTENT_URL` | Academy catalog on a fresh address | The stage 5 deploy was first blocked by `check-academy-source.mjs`: Cloudflare's edge still served pre-stage-1 bodies (`s-maxage=604800`) at exact URLs on `archmotive-academy-content.pages.dev`. The catalog moved to `archmotive-academy.pages.dev` (`noindex`; all 27 body paths 404, through the cache and from the origin) and the deploy passed. The owner then deleted the old project: its hostname and the deployments `f1abbf61` and `7f1bbc07` no longer resolve. |
| 31 Oct | `cc75106`: stage 4 (#22), migration 0016 | Retention on production | Owner's dry run (`ops.run_retention(300, true)`) completed with every count 0: nothing is old enough yet. pg_cron is on and `archmotive-retention` is scheduled at 03:23 UTC daily (active). The first nightly run is still to come. |
| 31 Oct | `cc75106` | Visitor analytics with the caps in `ops.limits` | `visits` returns 204 after 0016, so the collector reads the new limits. Signed out, Practice loads its catalog, with no console errors. |
| 31 Oct | `2de234e`: usage watch (#29) | First production run (manual) | Completed at level OK; no alert issue opened. Runs nightly at 03:17 UTC. |
| 31 Oct | `6c6cded`: stage 3 (#21), migration 0015 | Owner's check, signed in, plus a read-only query | An edit synced between two devices. Production showed 1 account, 0.03 MB counted, 3 first passes kept and the server sequence at 94. Signed out, the homepage still makes only the `visits` call. |
| 31 Oct | Before 0015 | Backup on production (manual run, 10:47 UTC) | Dump, encryption, restore drill and verification row all succeeded. |
| 31 Oct | `a626f0b`: stage 2 (#20), migration 0014 | Homepage, signed out, 8 s | One backend request, `functions/v1/visits` (204). No `rest/v1` and no `auth/v1/settings`; the baseline below had five requests. |
| 31 Oct | `a626f0b` | `/system-design`, signed out | `visits` with page `/system-design` returns 204, so both migration 0014 and the new collector accept it. `auth/v1/settings` is called only when the sign-in dialog opens. |
| 31 Oct | `a626f0b` | `functions.yml` | First CI deploy of `coach` and `visits`, with a token limited to Edge Functions (read-write) on this project. Docker Hub rate-limited the CLI's image pull; it bundled without Docker and both deploys succeeded. |
| 31 Oct | `79207bc`: hotfix #28 | Lesson, signed in | Owner confirmed the lesson no longer reloads in a loop. Signed out, the preview stays mounted. |
| 31 Oct | Stage 1 (#19; content #11, #14, #15), migration 0013 | Academy body paths on `archmotive-academy-content.pages.dev` | All 27 return 404, and signed out the lessons show previews. **Open:** two earlier deployments, `f1abbf61` and `7f1bbc07`, were deleted through the Cloudflare API but still serve bodies at their own URLs. They are re-tested every 3 h. |
| 31 Oct | Stage 0 (#18), migration 0012 | Backup on production (manual run, 05:02 UTC) | Dump, encryption, restore drill and verification row all succeeded. The nightly schedule takes over from 1 Nov. Each deploy to `main` runs the `smoke` job; on `a626f0b` it passed and `release.json` matched the commit. |

## Production baseline (30 Oct 2026, read-only checks)

| Check | Result |
|---|---|
| Academy lesson bodies | **Public.** `archmotive-academy-content.pages.dev` returned the full "Design a ticket booking system" lesson (49.8 KB, 16 sections) without sign-in, with `Access-Control-Allow-Origin: *`. |
| Homepage, signed out | Calls `functions/v1/visits`, `auth/v1/settings`, `rest/v1/exercises`, `rest/v1/tracks` and `rest/v1/concepts`. |
| Branch protection / rulesets | Not available on this GitHub plan for a private repository (API 403). Release gating therefore lives in `ci.yml`. |
| App repo secrets | Only `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Supabase functions are not deployed by CI. |
| Database sizes and applied migrations | Owner to run `docs/operations/inventory.sql` and record the aggregates here. |

## Findings

| ID | Finding (short) | Stage | Status | Evidence |
|---|---|---|---|---|
| F01 | Academy bodies publicly downloadable | 1 | Deployed ✓ | Bodies only in private tables (0013); public build is catalog + previews (content `academy-tests`); CI refuses deploy if a body is public |
| F02 | Protected bodies cached without re-checking access | 1 | Merged | Per-account cache, 7-day expiry then re-fetch through the RPC, cleared on sign-out; `tests/academy/content.test.ts` |
| F03 | Content caches not scoped to the account | 1 (Academy), 3 | Merged (Academy) | Academy bodies keyed per account and deleted with the account's local data; exercise cache (public content) unchanged |
| F04 | Homepage reads the catalog from the database | 2 | Deployed ✓ | `tests/app/anonymous-isolation.test.ts`: the homepage with accounts on makes no Supabase request (fails on the previous code with exactly the live baseline's calls); the catalog loads on first use |
| F05 | 30 s analytics heartbeat; retries after exhaustion | 2 | Merged | Heartbeat ~4 min with jitter; `429 {reason:"daily"}` pauses every tab until UTC midnight; throttling honours Retry-After (`tests/app/analytics-tracker.test.ts`) |
| F06 | Analytics budget row contention | 2 (measure), later | Planned | |
| F07 | Analytics misses Academy and lab routes | 2 | Deployed ✓ | Migration 0014 + collector: `/system-design`, `/lab/:lab` (`tests/db/analytics-routes.test.ts`); `visits` deployed by CI on 31 Oct and accepts `/system-design` |
| F08 | Sync pulls every workspace body; 200-row limit | 3 | Deployed ✓ | Incremental pull by server sequence, pages of 100 until a short page, per-account watermark that only passes settled rows; `tests/app/sync.test.ts` (250 named checkpoints arrive; old limit was 200) |
| F09 | Fixed retry schedule; role check every minute | 2 | Merged | Sync retries jittered ×0.5–1.5; role snapshot reused for 10 min (was every 60 s and on every focus) |
| F10 | No account-wide storage budget | 3 | Local ✓ | `account_usage` maintained by triggers on every write; growth past `ops.limits.account_bytes` (8 MB) refused with SQLSTATE 53400; Settings shows usage; `tests/db/durable-state.test.ts` |
| F11 | Browser verdicts treated as solves | 3 (durable state), 8 (verified attempts) | Partial | First passes recorded as `kind = 'practice'` in `user_problem_state`; server-verified attempts are stage 8 |
| F12 | Payments not live | Out of scope this round | — | |
| F13 | AI cost settlement edge cases | Out of scope this round | — | |
| F14 | No publishing or customer permissions | 0, 5 | Local ✓ | `customers.read` granted to admin only (constraint), enforced in every RPC; `tests/db/customers.test.ts`, `tests/db/rbac.test.ts` |
| F15 | No tested backup or restore | 0 | CI ✓ (synthetic), Owner | Synthetic drill green in CI on 30 Oct (17,490-byte encrypted dump of 26 tables restored, counts/policies/functions matched, recorded); production drill needs `BACKUP_DB_URL`, `BACKUP_PASSPHRASE` |
| F16 | Deploy not gated on security checks; no version manifest | 0 | Local ✓ | `ci.yml`: deploy needs `verify` (with `npm audit`) and `secrets` (gitleaks); `release.json`; `smoke` job |
| F17 | No capacity evidence | 9 | Planned | |
| F18 | Broad catalog; academy cache by count, not bytes | 1, later | Partial | Per-account cap of 80 bodies; byte budget and catalog sharding still to do |
| F19 | Outdated deployment docs | Each stage | Planned | |
| F20 | `lab_submissions` grows without limit | 4 | Local ✓ | Payload expiry by verdict, compacted (not deleted) by `ops.run_retention`; `tests/db/retention.test.ts` |
| F21 | Client-supplied ordering times | 3 | Deployed ✓ | `server_seq` / `server_received_at` set by trigger on every write (client values ignored); pruning orders by server sequence |
| F22 | Pruning could erase solve evidence | 3 | Merged | `user_problem_state` keeps the first pass; `reveal_solution` reads it; test prunes the passing run and the reveal is still free |
| F23 | No customer read model | 5 | Deployed ✓ | Profiles backfilled without changing ids; `admin_customers` / `admin_customer` with keyset pages and an audit log; owner page `/admin/customers` |
| F24 | Retention only runs on writes | 4 | Deployed ✓ (scheduled) | One scheduled job with a run ledger, backup gate, batches and timeouts; schedule via pg_cron (owner enables) |

## Stage log

### Stage 0: inventory, backups, release gate

- **Migration `0012_operations.sql`:**
  - adds the `ops` schema, with no API access: `backup_verifications`, `retention_runs` and `limits`;
  - adds `ops.backup_verified_within()`, the gate for destructive maintenance;
  - adds the permission values `customers.read` and `ops.manage`.
- **Backups:** `scripts/backup/*` and `.github/workflows/backup.yml`. The runbook is in
  `docs/operations/BACKUPS.md`.
- **Release gate:**
  - `ci.yml`: `npm audit` (production, high) in `verify`; gitleaks moved from `security.yml`;
    deploy needs both;
  - `dist/release.json` (no-store) and a `smoke` job that confirms the live site serves the
    deployed commit.
- **Inventory:** `docs/operations/inventory.sql`.
- **Owner:**
  - apply 0012;
  - add `BACKUP_DB_URL` and `BACKUP_PASSPHRASE`;
  - run the Backup workflow once;
  - run the inventory blocks and share the aggregates.

### Stage 1: protected Academy delivery

- **Migration `0013_protected_academy.sql`:**
  - `academy_assets`: Postgres checks each body's SHA-256 and size.
  - `academy_releases`: one current release at a time.
  - `academy_activate_release()`: refuses a release with missing assets; doubles as rollback.
  - `academy_asset()`: signed-in only; current release, or one retired within 30 days.
  - No grants to visitors or learners. The publisher can add, but not rewrite or delete.
- **Content repository:**
  - The build splits into a public catalog with previews and a private bundle.
  - `publish:academy` publishes the bundle in one transaction.
  - `academy.yml` runs validate → publish (DB) → deploy (catalog only), plus a manual `retire`
    job that deletes old Pages deployments still holding bodies.
- **App:**
  - The reader fetches bodies through the RPC, using a per-account cache.
  - Signed out, a lesson shows its preview and a sign-in prompt.
  - The old shared cache is purged, and the account's cache is cleared on sign-out.
  - `check-academy-source.mjs` now fails a deploy if any body is publicly readable.
- **Rollout order (owner)**, to avoid lessons breaking in between:
  1. Apply 0013.
  2. Add `CLOUDFLARE_*` secrets to the content repository.
  3. Merge the content PR, which publishes bodies to the database and then deploys the catalog
     only.
  4. Merge the app PR right after.
  5. Run the Academy workflow manually with *retire_old_deployments*.

  Between steps 3 and 4 (a few minutes), the old app can't load lessons it hasn't cached.

### Stage 2: anonymous traffic off the database

- **Catalog:** `ContentProvider` loads only when a page reads it.
- **Sign-in providers:** listed from `VITE_AUTH_PROVIDERS` (CI default `google,github`). Supabase
  Auth settings are fetched only when the sign-in dialog opens.
- **Analytics:**
  - Heartbeat about every 4 minutes, with jitter.
  - The daily cap is a 429 with `reason` and `Retry-After`, and every tab pauses until UTC
    midnight. Throttling only backs off.
  - The coarse `/system-design` and `/lab/:lab` routes are recorded (migration
    `0014_analytics_routes.sql`).
  - The owner report states its coverage limits.
- **Role check:** refreshed after 10 minutes, not on every focus.
- **Sync:** retries jittered.
- **Migration numbers from here:** stage 3 is 0015, stage 4 0016, stage 5 0017, stage 7 0018 and
  stage 8 0019.
- **Owner:**
  - apply 0014;
  - redeploy the `visits` Edge Function, which needs `SUPABASE_ACCESS_TOKEN` for
    `functions.yml` or a manual `supabase functions deploy visits`. Until then, Academy and lab
    pages are rejected by the old function (harmless: no count).

### Stage 3: durable learner state and paged sync

- **Migration `0015_durable_learner_state.sql`:**
  - **Server ordering:** a server sequence and receipt time on every learner write. Pruning uses
    them.
  - **Tombstones:** deleting or pruning a checkpoint or run leaves a tombstone. Other devices apply
    it, and an offline device can't upload the record again.
  - **First passes:** `user_problem_state` keeps the first pass, backfilled from existing passes
    and labelled `legacy`. `reveal_solution` reads it.
  - **Storage budget:** a per-account byte budget, counted after each write so a skipped duplicate
    isn't counted. Exceeding it raises SQLSTATE 53400.
  - **`my_storage()`:** reports usage for Settings.
- **Sync:** pulls by server sequence in pages, with a settle margin before the watermark advances.
  Tombstones remove this device's copies. A storage-full error explains itself and keeps the work
  locally.
- **Not in this stage:** conditional saves (409 on a stale version). The existing
  conflict-to-checkpoint behaviour is unchanged.
- **Owner:** apply 0015. It backfills sequence numbers, first passes and storage usage in one go;
  at the current size this takes seconds.

### Stage 4: safe retention

- **Migration `0016_retention.sql`:**
  - lab submission payload expiry: failed after 7 days, passed after 30;
  - `ops.run_retention(batch, dry_run)`: dry runs count; real runs need a drill within 36 hours,
    work in batches with timeouts, one at a time, recorded in the ledger;
  - compaction of lab payloads and old run check details;
  - old tombstones and analytics rows deleted;
  - a guarded pg_cron schedule.
- **Runbook:** `docs/operations/RETENTION.md`.
- **Tests:**
  - dry run changes nothing;
  - refusal without a drill, and the refusal is recorded;
  - bounded batches (2 + 2 + 1 + 0), safe to repeat;
  - write-ups, verdicts, hashes, first passes, reveal outcome and workspaces are untouched;
  - account usage drops;
  - learners can't call the job.
- **Owner:**
  - apply 0016 after 0015;
  - after a green production drill, run the dry run and share the counts;
  - then run once and enable the schedule.

### Stage 5: customer administration

- **Migration `0017_customers.sql`:**
  - `profiles`: private, backfilled from `auth.users` with ids unchanged.
  - `touch_profile()`: idempotent, writes at most every 5 minutes, not a sign-up trigger.
  - `customers.read`: admin only.
  - `admin_audit_log`: records every lookup, never the search text.
  - `admin_customers` (keyset pages, search) and `admin_customer`: support fields only, no
    code, notes or answers.
- **App:**
  - `/admin/customers` behind `RequirePermission`, with a nav link only for the admin;
  - `touch_profile` called at sign-in.
- **Test harness:** `auth.users` gains `created_at` and `last_sign_in_at`, as Supabase has.
- **Owner:** apply 0017. The Customers link appears for the admin account.

### Stage 6: consistent redesign

- **Audit:** the app, Academy and workspaces already share one palette (`--am-*`) and top bar.
  The drift was in structure:
  - 12 different corner radii;
  - a fixed failure red in the Academy that ignored dark mode;
  - a hard-coded shadow;
  - unstyled "Loading…" or "Opening…" lines on four screens;
  - no shared keyboard focus style.
- **Tokens:** radius, elevation, focus and motion tokens are added in `src/styles.css`
  (`docs/DESIGN_SYSTEM.md`). 76 stylesheet radii and Tailwind's radius scale now map to one
  four-step scale.
- **Fixes:**
  - the failure red and the shadow are on tokens;
  - one `Loading` component replaces the plain loading lines;
  - a global `:focus-visible` outline covers anything without its own focus style.
- **Accessibility:** axe-core checks the homepage, Practice, Settings, Premium, Privacy, the
  Academy hub and a lesson. It found and fixed one real issue: a homepage label that screen
  readers ignored.
- **Preserved:** routes, behaviour, learner data, and the homepage animation.

### Stage 7: multilingual execution (TypeScript, JavaScript, Python)

- **Runtime contract (`src/engine/kata/`):**
  - language-neutral scenarios;
  - one result shape with distinct statuses (passed, failed, compile error, timeout, platform
    error);
  - bounded output.
  - TypeScript and JavaScript run in QuickJS in a worker. Python runs in self-hosted Pyodide in an
    opaque-origin sandboxed frame. See `docs/EXECUTION.md`.
- **Migration `0018_katas.sql`:** the exercise and module kind `kata`, and `kata:` workspace and
  checkpoint keys.
- **Content repository:** three katas, each with starters and references in all three languages,
  visible and hidden scenarios, and an editorial:
  - LRU cache;
  - token bucket;
  - parking allocation.

  The publish gate (`tests/katas.test.ts`) runs every language. Hidden scenarios never reach
  public output (registry test).
- **App:**
  - `/kata/:slug` with a language picker and one draft per language, synced as a `kata:` workspace;
  - Practice lists the katas;
  - a pass is a practice pass worth 20 XP, kept in progress and synced.
- **Local headers:** the dev server and `vite preview` now apply `public/_headers` per path, the
  way Cloudflare does. Before, preview gave every path the `/*` block, so the runner would have been
  refused framing.
- **Java and C++:** deferred, with the criteria for reconsidering them, in `docs/EXECUTION.md`.
- **Owner:**
  - apply 0018 before merging the content PR, or publishing katas is refused;
  - after deploy, the smoke job checks the runner's headers on the live site.

## Practice and Premium roadmap (1 Nov 2026)

Practice is three formats only: chapters, drills and repository labs, each getting a language choice. Signed-in
learners get five problems free; Premium opens the rest. Passes are prepaid, one-time and never auto-renew. Launch
cost is ₹0.

### Stage 1: simplify, gate, and the Premium page

- **Free set:**
  - Chapters 1 and 2;
  - the drills `party-limits` and `webhook-storm`;
  - the lab incident `harbour-seats-freed-twice`.

  Everything else is Premium. In the Academy, the 13 foundations and the URL shortener and parking lot case
  studies are free; ticket booking, scale from zero and distributed messaging are Premium.
- **Migration `0019_premium_and_fair_use.sql` (additive):**
  - `exercise_body(id, revision)` and `content_module(hash)`: a signed-in learner, `has_premium()` for Premium
    content, and a counted load;
  - `academy_releases.premium_hashes`: Premium is a property of a release, not of a content-addressed asset, and
    `academy_asset()` checks the latest activated release that contains the asset;
  - fair use: `ops.take_quota` with per-day and per-minute limits for drafts, runs, checkpoints, lab submissions and
    loads, plus a site-wide daily write ceiling. All values are rows in `ops.limits`. Refusals are 54000 with a
    `retry_after` hint and roll back their own count. Writes with no learner (jobs, the service role) are never
    counted. Counters older than two days are pruned nightly.
- **Migration `0020_close_direct_content_reads.sql`**, applied only after this app is live: no browser reads
  `exercise_versions` directly, and `content_modules` lists kits only.
- **App:**
  - a Premium problem opens to its brief and an "Unlock with Premium" panel; signed-out visitors get a sign-in
    prompt, and a learner past the fair-use allowance gets a clear message;
  - Premium bodies are never cached on the device;
  - sync pauses at the allowance and keeps every change on the device until it resets;
  - Practice drops katas, adds a Free/Premium filter, badges, locks and an "unlock more" band; `/kata/...` opens
    Practice;
  - the Academy shows Premium lessons with a preview and the unlock panel, "Coming soon" for unreleased lessons, and
    "Practise this" links;
  - the Premium page shows the three passes (₹499, ₹899, ₹2,999), a Free vs Premium comparison, upcoming Premium
    problems, questions and answers, and a sticky call to action on phones. Until payments (stage 4), signed-in
    learners can ask to be told when passes open.
- **Content repository:** Premium flags (catalog metadata only, so no new revisions); every lesson declares `access`
  and its `practice` links; the Academy bundle lists Premium assets; katas are retired through `RETIRED_TRACKS`,
  which unpublishes the `katas` track.
- **Tests:**
  - database: free and Premium bodies, repositories and lessons; anonymous refusal; daily, burst, load and site
    limits; jobs never counted; counters closed to the API; pruning; no direct reads after 0020;
  - app: sync pauses and resumes; axe on the Premium page and every gate state;
  - content: exactly five free problems; Premium never in a body; katas retired; Premium lesson assets.
- **Owner:**
  - apply 0019, then merge the app PR;
  - re-pin and merge the content PR, which publishes the flags and retires the katas;
  - after the app is live, apply 0020.
