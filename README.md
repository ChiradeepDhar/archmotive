# Archmotive

Practise the engineering decisions your current job never lets you make.

Archmotive is a browser-based practice environment for backend and full-stack engineers. You change a working
booking service, run it against scripted production situations (duplicate webhooks, out-of-order events,
partial failures, stale caches, format migrations) and read evidence-backed results.

## Status: first web prototype

Implemented and working:

- **Scenario engine.** User code runs in QuickJS (WebAssembly) inside a Web Worker against simulated services:
  document database with transactions, cache with TTLs, email, ledger, payment refunds, provider redelivery and
  fault injection. Runs are deterministic: same code, scenario version and seed give the same trace.
- **Runner isolation.** No DOM, network, browser storage or packages inside user code. Time, memory, step,
  effect and output limits. A Worker that stops responding is terminated and recreated; drafts are unaffected.
- **Grading outside user code.** Checks read only responses, recorded effects and timing. Each check states its
  rule, links evidence to timeline steps, and explains why it matters and where to look.
- **Content as data.** Six connected chapters of *The Booking Service That Keeps Growing* and 15 daily drills with
  seeded variations live in the private `aftermerge-content` repository, are validated in CI and served from a
  database registry on demand. The app bundle contains no exercises. See `docs/CONTENT_ARCHITECTURE.md`.
- **Browser app.** Landing page, dashboard, workspace (brief, contract, hints, notes, history; Monaco editor;
  checks, timeline, state and logs), five-variation stress runs, checkpoints, restore, replay comparison with a
  source diff, practice library with filters, settings with export and local data deletion.
- **Local persistence.** IndexedDB for drafts, checkpoints, runs and progress, with an in-memory fallback that is
  announced to the user.
- **Progression.** Visible XP rules, milestones, practice days and weekly goal (no streak resets), rule-based
  daily drill recommendations with stated reasons, and "observed in these scenarios" concept evidence.

- **Delivery and security (week 1 of the zero-cost plan).** CI on every push (typecheck, 242 tests, build), deploys
  to Cloudflare Pages only after the checks pass, and a security workflow (npm audit, gitleaks, Semgrep, OWASP ZAP
  baseline). Actions are pinned to commit SHAs; Dependabot covers npm and Actions. See `SECURITY.md`.

- **Accounts and sync (week 2).** GitHub sign-in through Supabase Auth; local-first sync with a durable offline queue;
  conflict handling that never discards code; progress merged across devices; guest work moved into the account
  without overwriting it; account deletion. Row-level security is tested in CI against real PostgreSQL. Switched on
  once the Supabase project exists: `docs/SUPABASE_SETUP.md`.

- **Sign-in gate.** Like LeetCode: anyone can read missions and edit code; running, variations, checkpoints, restore,
  reset and comparisons open a sign-in dialog. After GitHub the learner returns to the same page and their draft moves
  into the account. Handles declined sign-in, expired sessions, other tabs, offline and small screens.

- **Incident replay.** Every run can be watched as a moving system: requests, the service, database, cache, email,
  ledger and refunds, step by step, opening where a check failed, with gauges, time-travel database state and a jump
  to the handler in the editor. Two versions replay side by side in comparisons.

- **Solutions with a points rule.** Every exercise has a Solution button: a written walkthrough, the starting code
  next to the fix, an alternative approach, and a comparison with your code. Opening it before solving means that
  exercise awards no points; the server records the reveal.
- **Repository debugging labs.** An incident in a realistic repository (Tidewater's booking service: 42 files):
  read the evidence, explore with a file tree and search, reproduce with a simulated terminal (`npm test`,
  `npm run reproduce`) and a Requests panel against a running copy of the service, fix it, add a regression test,
  and submit with a write-up. The patch is graded on four criteria (incident fixed, behaviour kept, unseen
  variants, test proves it). Everything runs in the browser at $0 (`src/engine/lab`).
- **Workspace protection.** Inside a workspace, copying stays in the workspace, printing is blank, leaving the
  window covers the screen, and a faint watermark carries a short account code. A deterrent, not a guarantee.
- **Premium and AI coach (early access).** A hint ladder, step explanations and solution reviews (Claude Opus 5.5),
  behind entitlements and hard spending caps. Off and free until switched on. See `docs/AI_COACH.md`.

Not implemented yet (week 4 of the zero-cost plan): nightly backups, error reporting, and payments.

Private visitor analytics are implemented behind activation settings: `/analytics` shows active browsers,
unique visitors and page views only to the single application admin. Central RBAC uses `admin` and `learner`
roles with a shared permission guard for navigation, routes and database access. Apply migrations through `0007`
and deploy the collector before enabling collection; see [RBAC](docs/RBAC.md) and [Visitor analytics setup](docs/VISITOR_ANALYTICS.md).

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine, judge, row-level security, sync, sign-in gate, replay, coach (159 tests)
npm run typecheck
npm run build      # production build in dist/
npm run preview    # serves dist/ with the production security headers from public/_headers
```

Exercises are authored in `aftermerge-content` (see its README). Run that repository next to this one; with
`VITE_CONTENT_SOURCE=local` the dev server reads its last local build instead of the registry.

## Deploy (Cloudflare Pages, free)

Live at **https://archmotive.pages.dev**. Every push to `main` that passes CI deploys there automatically; other
branches and pull requests get preview URLs. Setup, limits and recovery: `docs/FREE_DEPLOYMENT.md`.

## Known limitations

- The simulator models event order and dependency failures; it does not run real concurrent transactions,
  Node.js, Docker or PostgreSQL.
- Results are learning records computed in the browser, not verified credentials, so a pass is self-reported.
