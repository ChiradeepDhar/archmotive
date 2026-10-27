# AfterMerge leaderboard proposal

Status: product and engineering proposal. No public leaderboard, competitive timer, or score collection has been enabled by the UI refresh.

## Recommended first release

Launch a **Weekly Incident Challenge** with **Concept Leagues**, supported by private personal bests. Add timed sprints after an authoritative timer and judge exist. This gives AfterMerge a distinctive competition around engineering judgment: preserving invariants when requests duplicate, events arrive late, dependencies fail, or cached information goes stale.

| Type | What users compete on | Ranking and format | Priority |
| --- | --- | --- | --- |
| Weekly Incident Challenge | One incident available free to everyone that week | Frozen exercise version and hidden scenario pool; correctness and resilience first, solve time last | First public board |
| Concept Leagues | Idempotency, state transitions, retries, consistency, validation | Verified distinct incident completions, weighted by published difficulty; weekly and seasonal views | First release, once enough verified incidents exist |
| Robustness Cup | Unseen seeded variations: duplicate requests, reordered events, intermittent failure | Critical rules, check coverage, then hidden variation coverage; deterministic resource budgets where relevant | Next release |
| Timed Incident Sprints | An explicitly timed 15- or 30-minute incident | Opt-in server-started session; strongest valid result before expiry, elapsed time as final tie-break | After trusted timing/judging |
| Personal Bests | Improving one's own solutions and scenario coverage | Private comparison with previous runs; no public rank required | Early companion feature |
| Small Cohort Board | A team or voluntary practice group tackling the same weekly challenge | Same published rules, weekly reset, with a view around one's own position | Later, when community size supports it |

Topic-specific boards offer several routes to achievement, rather than making total XP the only public comparison. The recommendation is informed by educational leaderboard research exploring both overall and topic-level feedback; it is a design hypothesis for AfterMerge, not evidence of a guaranteed engagement increase. [Park and Kim, 2021](https://games.jmir.org/2021/2/e14746/)

## Ranking rules

For an individual challenge, compare these fields in order, rather than combining them into a speed-heavy points formula:

1. **Critical business rules:** a result preserving every critical invariant ranks above one violating an invariant. Publish which rules are critical.
2. **Check coverage:** proportion of authoritative checks passed on the same frozen challenge.
3. **Robustness:** proportion of hidden failure variants passed, using the same seed pool and evaluation rules for all competitors.
4. **Resource budget, if applicable:** deterministic simulated calls, retries, or allocations. Avoid machine-dependent execution benchmarks.
5. **Human solve time:** the final tie-break, measured by the server. A fast partial solution cannot outrank a fully passing solution.

Example: a solution passing all checks across 10/10 hidden variants in 18 minutes ranks above one passing all visible checks but only 7/10 hidden variants in 4 minutes. Equal published ranking tuples share a rank; round elapsed time to seconds and use a stable display order without silently breaking ties by submission ID.

Keep one best eligible result per user per challenge. For Concept Leagues, count each exercise revision once per season, with published difficulty weights; rerunning an easy exercise must not farm points. Freeze published challenge rules for the season and retain results independently of the recent-run log. Practice retries should remain useful learning activity, without a general penalty for experimentation.

## Timers and existing data

The repository currently records run summaries with scenario/version/seed, check outcomes, runner version, and a client-created timestamp. Full source snapshots and replay traces in run history remain on the device; account workspaces have their own code sync. None of these records should become public simply to make a leaderboard.

Important gaps in the current model:

- `RunTrace.wallMs` measures code-runner execution, not time a person spent solving an incident. It varies with device performance and is unsuitable as the solve-time score.
- Chapter/drill `startedAt` and `completedAt` can include idle and offline periods. They are not a trusted challenge stopwatch.
- Account-owned `runs` are client-written summaries. Ownership checks do not establish that a claimed pass or timestamp is correct.
- The recent-run store prunes older records. It cannot establish a trustworthy lifetime count of distinct solutions.
- Public aliases, competition opt-in, frozen challenge rules, verified scoring, and authoritative challenge sessions do not exist yet.

Private personal-best views can use available coverage and seed evidence, clearly limited to retained history. A competitive solve-time feature needs the new session model below.

## Backend design

| Record | Purpose |
| --- | --- |
| `public_profiles` | Opt-in display alias and ranking visibility; no public email or source code |
| `challenges` | Frozen content revision/hash, scenario version, runner version, hidden seed-set hash, published rule weights, opening/closing times |
| `challenge_sessions` | Authenticated user, challenge, server-issued start/expiry times, nonce, status; reloads reuse the same session |
| `submissions` | Session, idempotency key, source hash, server-received timestamp, pending/verified/rejected state |
| `verified_results` | Authoritative judge output and ranking tuple; writable only by the judge service |
| Public ranking projection | Alias, safe score breakdown, shared rank and eligible time; separate from private workspace and run tables |

Measure elapsed time from the server-issued start to the server's submission receipt, excluding judge queue time. Enforce challenge windows, session expiry, ownership, nonce and idempotency on the server. A refresh or reconnection must not reset the clock. Offline normal practice remains available; it does not produce a verified competitive result.

Run submitted code in an isolated, resource-limited judge with no network access or application credentials. Do not evaluate learner code directly in an authenticated API handler or a database function. The current QuickJS isolation and deterministic engine are useful starting points, but need a dedicated backend threat model and deployment design. Pin exercise/runner versions and hidden seed pools, and retain auditable result records.

Use authorization policies so a client can request its own challenge session and submit its own work, but cannot write verified results or another person's records. Keep judge credentials out of browser code. Existing private tables should retain their access boundaries; expose a separate, minimal public view. [Supabase row-level security documentation](https://supabase.com/docs/guides/database/postgres/row-level-security)

## Experience and rollout

1. Add a weekly challenge card to Dashboard and a challenge entry in Practice once the backend is ready. Show the incident's concepts, difficulty, time rules, and scoring before users enter.
2. Offer an explicit **Enter timed challenge** action for ranked sprints. Normal practice stays untimed. Show the active timer, expiry, and reconnection state throughout a ranked attempt.
3. Provide weekly, concept, and personal-best views. Show each score's correctness, robustness, and time breakdown; include a view near the user's position and a clear newcomer route.
4. Make public participation opt-in with aliases and a visible way to leave the board. Avoid publishing code, email, private workspaces, or full replay traces.
5. Give all participants the same challenge access and scoring. Premium must not buy score multipliers. State AI-assistance rules clearly and consider separate assisted/open categories; do not claim to detect external AI reliably.
6. Keep previous seasons as archives, while a new week offers a fresh start. Avoid punishing missed days or equating rank with a complete measure of engineering ability.

Suggested implementation order: trusted judge and session model → weekly challenge and opt-in profiles → concept leagues → robustness events → timed sprints and voluntary cohorts. Track participation, completion, return visits, and newcomer retention before assuming that public ranking improves the product.
