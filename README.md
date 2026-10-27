# AfterMerge

Practise the engineering decisions your current job never lets you make.

AfterMerge is a browser-based practice environment for backend and full-stack engineers. You change a working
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
- **Content.** Six connected chapters of *The Booking Service That Keeps Growing* and 15 daily drills with seeded
  variations.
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

Not implemented yet (weeks 2 to 4 of the zero-cost plan): Supabase sign-in, cloud sync and row-level security
policies, guest-to-account migration, questions served from a database-backed registry, backups and error reporting.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine boundaries + content validation (242 tests)
npm run typecheck
npm run build      # production build in dist/
npm run preview    # serves dist/ with the production security headers from public/_headers
```

Content authors: after changing a scenario, bump its `version` and run `npm run content:fingerprint`.

## Deploy (Cloudflare Pages, free)

Pushes to `main` deploy automatically once `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set as GitHub
Actions secrets. Other branches get preview URLs. Setup, limits and recovery: `docs/FREE_DEPLOYMENT.md`.

## Known limitations

- The simulator models event order and dependency failures; it does not run real concurrent transactions,
  Node.js, Docker or PostgreSQL.
- Results are learning records computed in the browser, not verified credentials.
- Progress lives in one browser until cloud sync is added. Use Settings → Export to keep a copy.
