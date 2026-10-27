# Security Policy

## Supported versions

AfterMerge is pre-1.0 and ships from `main`. Only the latest commit on `main` (and the build deployed from it)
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
  variables. `src/app/supabase.ts` refuses to start sync if it is given one. It may exist only as a GitHub Actions
  secret for the week 3 content publish job.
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
| Solutions kept out of the bundle | Reference and alternative implementations are used by tests only; a bundle check confirms they are not shipped. | `src/content/booking/code.ts` |
| Supply chain | `npm ci --ignore-scripts`, lockfile, pinned Wrangler, GitHub Actions pinned to commit SHAs, Dependabot for npm and Actions. | `.github/` |
| Continuous checks | Typecheck, 299 engine, content, row-level security, sync and sign-in tests, npm audit, gitleaks, Semgrep, OWASP ZAP baseline against the production build and headers. | `.github/workflows/` |
| Deploy gate | Cloudflare deploys only after every CI check passes. | `.github/workflows/ci.yml` |
| Row-level security | Every table owned per user; `anon` has no access; checkpoints and runs immutable; no TRUNCATE; size limits; tested in CI against real PostgreSQL, including a check that the tests catch a disabled or loosened policy. | `supabase/migrations/`, `tests/db/rls.test.ts` |
| Sign-in | GitHub OAuth only (email sign-in off), PKCE flow, no repository access requested. | `src/app/supabase.ts`, `docs/SUPABASE_SETUP.md` |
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
| Malicious or broken deployment | Cloudflare dashboard → Workers & Pages → aftermerge → Deployments → roll back to the last good deployment. |
| Sandbox escape reported | Roll back to the deployment before the vulnerable change; if every version is affected, deploy a build with the Run buttons disabled, then patch and redeploy. |
| Leaked Supabase secret or `service_role` key | Supabase → Project Settings → API Keys → rotate or revoke; update any GitHub secret that held it; review database logs. |
| RLS bypass reported | Confirm with a second test account; add the failing case to `tests/db/rls.test.ts`; fix the policy in a new migration; apply it in the SQL editor; redeploy. |
| Spam sign-ups | Tighten Supabase Auth rate limits; ban the user (`update auth.users set banned_until = 'infinity' where id = '<uuid>'`). |
| Compromised GitHub OAuth app secret | GitHub → Developer settings → OAuth Apps → AfterMerge → generate a new secret, delete the old one; paste the new one into Supabase. |
| Database rows lost or corrupted | Restore from the last nightly encrypted dump (free tier has no managed backups). |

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
- [x] Cloudflare secrets added and the first production deploy verified (2026-10-27, https://aftermerge.pages.dev)
- [x] Dependabot alerts and security updates switched on in repository settings
- [x] Row-level security migration and automated cross-user access tests (week 2)
- [ ] Supabase project created, migration applied, GitHub sign-in configured (`docs/SUPABASE_SETUP.md`)
- [ ] Nightly encrypted database backup with a rehearsed restore (week 4)
- [ ] Error reporting (Sentry free plan) (week 4)
- [ ] Own domain, `security@` mailbox and `security.txt`

## Recommended spend and usage alerts

| Service | Alert at | Hard cap | Where |
| --- | --- | --- | --- |
| Cloudflare Pages | 400 of 500 monthly builds | Builds queue at 500 | Cloudflare dashboard → Workers & Pages |
| GitHub Actions | 1,600 of 2,000 monthly minutes (private repository) | Jobs stop at the limit | GitHub → Settings → Billing |
| Supabase (week 2) | 80% of 500 MB database or 5 GB egress | Free-tier limits | Supabase → Project → Usage |
