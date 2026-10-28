# Security Policy

## Supported versions

Archmotive is pre-1.0 and ships from `main`. Only the latest commit on `main` (and the build deployed from it)
receives security fixes.

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

- **Contact:** open a private security advisory at
  <https://github.com/ChiradeepDhar/aftermerge/security/advisories/new>.
  A `security@` address and `/.well-known/security.txt` will be added once the product has its own domain.

Include, where possible: what the issue is and its impact, steps to reproduce or a minimal proof of concept, the
affected commit or URL, and your assessment of severity.

You can expect acknowledgement within **72 hours**, an initial triage and fix window within **7 days**, and credit in
the release notes unless you prefer to stay anonymous.

## Scope

In scope:

- The web application in this repository and its deployed build.
- The scenario runner: escaping the QuickJS sandbox or the Web Worker, reaching the page, its storage or the network
  from learner code, or bypassing the runner's time, memory and output limits.
- Content-Security-Policy and other headers in `public/_headers`.
- CI and deployment workflows in `.github/workflows/`, including secret handling.
- Supabase schema, row-level security policies and functions in `supabase/migrations/`, and the sync code in
  `src/app/sync.ts` and `src/app/store.ts` (for example, reaching another user's rows, or one account's local data
  appearing in another account's session).
- The judge (`src/engine/judge.ts`): exercise code reaching the page, or learner code reaching the judge or its
  checks; the content registry's row-level security (premium content without an entitlement, answer keys from a
  browser, the publisher role rewriting history or reaching learner data).
- The AI coach Edge Function (`supabase/functions/coach`): bypassing entitlements or spending caps, extracting
  answer keys for an exercise you have not passed, or other users' data.

Out of scope:

- Changing your own browser-computed results. Practice results are learning records, not credentials, and are
  computed on your device by design.
- Attacks that need a compromised browser, operating system or device.
- Third-party dependencies (report upstream), unless this app's usage makes them exploitable.
- Volumetric denial of service against Cloudflare or Supabase infrastructure.

## Handling of secrets

- The browser bundle contains no secrets. Anything shipped to the browser is public by design.
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the publishable or anon key) are public and stored as GitHub
  Actions **variables**. Row-level security is what protects data.
- A Supabase `service_role` or secret key must never appear in client code, `.env` files committed to Git, or `VITE_*`
  variables. `src/app/supabase.ts` refuses to start sync if it is given one. It exists only inside Supabase, where
  the coach Edge Function reads it from its environment.
- Content is published with the least-privilege `content_publisher` role, not the service role. Its connection
  string (`CONTENT_DB_URL`) is a secret of the private `aftermerge-content` repository only.
- `ANTHROPIC_API_KEY` exists only as a Supabase Edge Function secret, never in GitHub or the browser.
- `SUPABASE_ACCESS_TOKEN` (function deploys) and `ENGINE_REPO_TOKEN` (read-only engine checkout for the content
  repository) are GitHub Actions secrets.
- `CLOUDFLARE_API_TOKEN` is scoped to Cloudflare Pages edit for this account and lives only in GitHub Actions secrets.
- `.env` and `.env.local` are gitignored; gitleaks scans every push and the full history.

## Defence in depth: what is in place

| Layer | Mechanism | Where |
| --- | --- | --- |
| Learner code isolation | Runs in QuickJS (WebAssembly) inside a dedicated Web Worker: no DOM, network, storage or tokens. Only the simulated `ctx` API is reachable. | `src/engine/worker.ts`, `src/engine/runner.ts` |
| Runner limits | 500 ms per handler, 3 s per run, 32 MB memory, 256 KB stack, caps on steps, effects, records, logs and response size; a watchdog terminates and replaces a stuck Worker. | `src/engine/types.ts`, `src/engine/client.ts` |
| Deterministic, host-owned state | Simulated services live on the host side of the sandbox; learner code reaches them only through validated JSON calls. | `src/engine/world.ts` |
| Grading outside learner code | Checks read only recorded responses and effects, never values the learner's code reports about itself. | `src/engine/grade.ts` |
| Browser hardening | Strict CSP (no inline or external scripts; WebAssembly compile only), HSTS, frame blocking, nosniff, Permissions-Policy, COOP and CORP. | `public/_headers` |
| Exercises are data, not code in the bundle | Exercises live in the private `aftermerge-content` repository and reach browsers from the registry; the app bundle contains none, and answer keys never leave the server. | `docs/CONTENT_ARCHITECTURE.md` |
| Exercise logic sandbox | Scenario builds and checks run in the judge, a QuickJS runtime separate from the learner's, with time and memory limits; the two only exchange JSON. | `src/engine/judge.ts`, `tests/engine/judge.test.ts` |
| Content integrity | Kits are content-addressed and verified (SHA-256) before running; revisions are append-only; CI proves every build and grade against recorded golden hashes. | `src/content/registry.ts`, `aftermerge-content/golden.json` |
| Content registry access | Published content is public, premium content needs an entitlement, answer keys have no browser grants; the publisher can only add. Tested against real PostgreSQL. | `supabase/migrations/0002_content_registry.sql`, `tests/db/content-rls.test.ts` |
| Solutions | Answer keys and editorials have no browser grants. `reveal_solution()` (SECURITY DEFINER, signed-in only) returns them for published exercises, Premium-only ones only with an entitlement, records the reveal once with whether the learner had already passed (decided on the server from their runs), and allows 30 new reveals per user per day. Reveals cannot be inserted, changed or deleted from a browser. Tested against real PostgreSQL. | `supabase/migrations/0009_solution_reveals.sql`, `tests/db/solution-reveals.test.ts` |
| Workspace content protection | Inside a workspace, copies stay in an in-app clipboard (the system clipboard gets a notice), printing is blank, Ctrl/⌘+P and Ctrl/⌘+S are intercepted, Print Screen and leaving the window cover the screen, and a tiled watermark shows a short account code (never the email) and the date, restored if removed. **A deterrent, not a security boundary:** OS screenshot shortcuts that act before the page loses focus, phone cameras and developer tools cannot be blocked; the watermark makes captures traceable. | `src/workspace/Protection.tsx`, `src/app/protect.ts`, `tests/app/protect.test.ts` |
| Repository lab runtime | Lab repositories, their tests and the lab's checks run only in QuickJS inside a dedicated Web Worker (`archmotive-lab`): no DOM, network, storage or host APIs; 64 MB memory and a 4 s wall-clock budget per call; a stopped loop is reported even if the code catches the interrupt. The database, queues, payment provider, email and clock are host-owned, deterministic simulations; checks read those records, never what the repository reports about itself. | `src/engine/lab/`, `tests/engine/lab-runtime.test.ts` |
| Simulated terminal | Commands are parsed against an allow-list (npm test/run, node, ls, cat, grep, git status/diff/checkout) and served from the repository's files and the lab runtime. Nothing runs on any machine. | `src/engine/lab/shell.ts` |
| Lab grading and submissions | A submission is frozen as a unified diff from the starting repository (SHA-256 recorded) and the graded files are rebuilt from it. Protected checks run in their own QuickJS runtime and drive the service from outside. The repository's original tests run in their starting versions, so editing a test cannot excuse the code. Platform failures are reported apart from wrong answers. **Practice-grade:** checks are downloaded with the lab, so a determined learner can read them; the grader is a pure function so it can move to a server for ranked use. Submissions are owner-only (insert and select; no update or delete) and size-capped. Starting repositories are public content modules; every incident of a repository shares one starting codebase, so no published file contains another incident's fix. | `src/engine/lab/verify.ts`, `supabase/migrations/0010_repository_labs.sql`, `tests/db/labs.test.ts` |
| Premium and AI spend | Learners cannot grant themselves premium; each coach request reserves its worst-case cost atomically under per-user and global daily caps; only counts are stored. | `supabase/migrations/0003_premium_ai.sql`, `tests/db/premium-rls.test.ts` |
| AI coach input handling | Origin allow-list, signed-in learners only, size limits, learner text delimited as data, plain-text rendering, exercise context loaded server-side. | `supabase/functions/coach`, `tests/app/coach-lib.test.ts` |
| Supply chain | `npm ci --ignore-scripts`, lockfile, pinned Wrangler, GitHub Actions pinned to commit SHAs, Dependabot for npm and Actions. | `.github/` |
| Continuous checks | Typecheck, 200 engine, judge, row-level security, sync, sign-in, replay, analytics and coach tests (plus 121 content validation tests in `aftermerge-content`), npm audit, gitleaks, Semgrep, OWASP ZAP baseline against the production build and headers. | `.github/workflows/` |
| Deploy gate | Cloudflare deploys only after every CI check passes. | `.github/workflows/ci.yml` |
| Row-level security | Every table owned per user; `anon` has no access; checkpoints and runs immutable; no TRUNCATE; size limits; tested in CI against real PostgreSQL, including a check that the tests catch a disabled or loosened policy. | `supabase/migrations/`, `tests/db/rls.test.ts` |
| Sign-in | Google and GitHub OAuth only (email and password sign-in off), PKCE flow, minimal scopes (name and email; no repository, mail or file access). The dialog offers only providers Supabase reports as enabled. Identities with the same verified email link to one account. When `VITE_GOOGLE_CLIENT_ID` is set, Google returns an ID token to this site's `/auth/google` instead of Supabase's callback: a per-attempt `state` kept in the tab rejects replies the tab did not ask for (login CSRF), a per-attempt nonce (sent to Google hashed) binds the token to this attempt, both are single-use, the token is removed from the address bar before use, and Supabase verifies its signature, issuer, audience and nonce. | `src/app/auth.ts`, `src/app/supabase.ts`, `src/app/googleSignIn.ts`, `tests/app/google-sign-in.test.ts`, `docs/SUPABASE_SETUP.md` |
| Sign-in gate | Running, saving and comparing ask for sign-in. This is a product rule, not a security boundary: code runs in the visitor's own browser, and cloud data is protected by row-level security. | `src/app/auth.ts`, `src/ui/SignInDialog.tsx` |
| Post-sign-in redirect | Only same-app paths are accepted, so the callback cannot be used as an open redirect; tested against absolute, protocol-relative, backslash, `javascript:` and control-character inputs. | `src/app/auth.ts`, `tests/app/auth.test.ts` |
| Key guard | The client refuses `service_role` and `sb_secret_` keys and non-Supabase URLs. | `src/app/supabase.ts`, `tests/app/supabase.test.ts` |
| Account separation on shared devices | Local records are scoped by owner (`guest` or `u:<user id>`); guest writes are never uploaded; sign-out can remove the account's local copy. | `src/app/store.ts`, `tests/app/sync.test.ts` |
| Account deletion | `delete_current_user()` is SECURITY DEFINER, scoped to `auth.uid()`, executable only by signed-in users, and cascades to all data. | `supabase/migrations/0001_learner_data.sql` |

## Abuse and incident response playbook

The runbook for when, not if, something goes wrong. Pre-decided so nothing is improvised during an incident.

### Triage: first 15 minutes

1. **Confirm the report.** Reproduce it or get a recording or log. Do not act on unreproduced suspicions.
2. **Classify severity.**
   - **P0**: active data exfiltration, account takeover, sandbox escape to the page, a leaked deployment token.
   - **P1**: privilege escalation, a row-level security bypass affecting more than one user, partial data leak.
   - **P2**: a single-user exploit, denial of service against one browser, abuse of free-tier limits.
   - **P3**: informational, theoretical or low impact.
3. **Snapshot evidence** (screenshots, logs, URLs, request details) before anything is patched.

### Containment

| Threat | Containment action |
| --- | --- |
| Leaked `CLOUDFLARE_API_TOKEN` | Cloudflare dashboard → My Profile → API Tokens → Roll; update the GitHub secret; check Pages deployments for anything unexpected and roll back. |
| Malicious or broken deployment | Cloudflare dashboard → Workers & Pages → archmotive → Deployments → roll back to the last good deployment. |
| Sandbox escape reported | Roll back to the deployment before the vulnerable change; if every version is affected, deploy a build with the Run buttons disabled, then patch and redeploy. |
| Leaked Supabase secret or `service_role` key | Supabase → Project Settings → API Keys → rotate or revoke; update any GitHub secret that held it; review database logs. |
| RLS bypass reported | Confirm with a second test account; add the failing case to `tests/db/rls.test.ts`; fix the policy in a new migration; apply it in the SQL editor; redeploy. |
| Spam sign-ups | Tighten Supabase Auth rate limits; ban the user (`update auth.users set banned_until = 'infinity' where id = '<uuid>'`). |
| Compromised GitHub OAuth app secret | GitHub → Developer settings → OAuth Apps → Archmotive → generate a new secret, delete the old one; paste the new one into Supabase. |
| Database rows lost or corrupted | Restore from the last nightly encrypted dump (free tier has no managed backups). |
| Leaked `CONTENT_DB_URL` | `alter role content_publisher with password '<new>'` in the SQL editor; update the secret in `aftermerge-content`. The role cannot read learner data or rewrite published revisions. |
| Bad or malicious content published | Re-point `exercises.current_revision` to the last good revision (or set `published = false`); revert the commit in `aftermerge-content`. Earlier revisions are never deleted. |
| Leaked `ANTHROPIC_API_KEY` or runaway AI spend | Set the function secret `AI_ENABLED` to `false` (immediate); revoke the key in the Anthropic Console; check `ai_budget` and `ai_usage`. Prepaid credits with auto-reload off cap the worst case. |

### Communication

- **P0 or P1 affecting users:** a banner in the app and a short, specific notice: what happened, what data was
  affected, what users should do. India's DPDP Act 2023 requires notifying affected users of personal-data breaches.
- **P2 or P3:** a post-incident note in `docs/` only.

### Recovery and post-incident review

1. Patch the root cause and add a test where feasible.
2. Verify the fix on a preview deployment before production.
3. Record the finding, fix and date.
4. Update this playbook if the incident revealed a new kind of attack.

### Drills

Quarterly: pick one row from the containment table and time it. If it takes more than 10 minutes, simplify it.

## Pre-launch checklist

- [x] Strict security headers on every response (`public/_headers`)
- [x] CI: typecheck, tests, content validation, build; deploy only after green checks
- [x] Security CI: npm audit, gitleaks, Semgrep, OWASP ZAP baseline
- [x] Dependabot for npm and GitHub Actions; Actions pinned to SHAs
- [x] Cloudflare secrets added and the first production deploy verified (2026-10-27, https://archmotive.pages.dev)
- [x] Dependabot alerts and security updates switched on in repository settings
- [x] Row-level security migration and automated cross-user access tests (week 2)
- [x] Supabase project created, migration applied, GitHub sign-in configured (`docs/SUPABASE_SETUP.md`)
- [ ] Content registry and Premium migrations applied; content published from `aftermerge-content`
- [ ] AI coach deployed (stays off until `ANTHROPIC_API_KEY` and `AI_ENABLED=true` are set)
- [ ] Nightly encrypted database backup with a rehearsed restore (week 4)
- [ ] Error reporting (Sentry free plan) (week 4)
- [ ] Own domain, `security@` mailbox and `security.txt`

## Recommended spend and usage alerts

| Service | Alert at | Hard cap | Where |
| --- | --- | --- | --- |
| Cloudflare Pages | 400 of 500 monthly builds | Builds queue at 500 | Cloudflare dashboard → Workers & Pages |
| GitHub Actions | 1,600 of 2,000 monthly minutes (private repository) | Jobs stop at the limit | GitHub → Settings → Billing |
| Supabase (week 2) | 80% of 500 MB database or 5 GB egress | Free-tier limits | Supabase → Project → Usage |
| Anthropic (AI coach) | Daily cap `COACH_DAILY_BUDGET_USD` (default $2) | Prepaid credits, auto-reload off | console.anthropic.com → Billing |
