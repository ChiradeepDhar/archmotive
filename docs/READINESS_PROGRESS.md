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
| F01 | Academy bodies publicly downloadable | 1 | Planned | Baseline above |
| F02 | Protected bodies cached without re-checking access | 1 | Planned | |
| F03 | Content caches not scoped to the account | 1 (Academy), 3 | Planned | |
| F04 | Homepage reads the catalog from the database | 2 | Planned | Baseline above |
| F05 | 30 s analytics heartbeat; retries after exhaustion | 2 | Planned | |
| F06 | Analytics budget row contention | 2 (measure), later | Planned | |
| F07 | Analytics misses Academy and lab routes | 2 | Planned | |
| F08 | Sync pulls every workspace body; 200-row limit | 3 | Planned | |
| F09 | Fixed retry schedule; role check every minute | 2 | Planned | |
| F10 | No account-wide storage budget | 3 | Planned | |
| F11 | Browser verdicts treated as solves | 3 (durable state), 8 (verified attempts) | Planned | |
| F12 | Payments not live | Out of scope this round | — | |
| F13 | AI cost settlement edge cases | Out of scope this round | — | |
| F14 | No publishing or customer permissions | 0 (enum values), 5 | Local ✓ (values) | `tests/db/operations.test.ts` |
| F15 | No tested backup or restore | 0 | Local ✓, Owner | `.github/workflows/backup.yml`, synthetic drill on PRs; needs `BACKUP_DB_URL`, `BACKUP_PASSPHRASE` |
| F16 | Deploy not gated on security checks; no version manifest | 0 | Local ✓ | `ci.yml`: deploy needs `verify` (with `npm audit`) and `secrets` (gitleaks); `release.json`; `smoke` job |
| F17 | No capacity evidence | 9 | Planned | |
| F18 | Broad catalog; academy cache by count, not bytes | 1 | Planned | |
| F19 | Outdated deployment docs | Each stage | Planned | |
| F20 | `lab_submissions` grows without limit | 4 | Planned | |
| F21 | Client-supplied ordering times | 3 | Planned | |
| F22 | Pruning could erase solve evidence | 3 | Planned | |
| F23 | No customer read model | 5 | Planned | |
| F24 | Retention only runs on writes | 4 | Planned | |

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
