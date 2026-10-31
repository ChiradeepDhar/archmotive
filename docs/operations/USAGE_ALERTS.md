# Usage alerts

The **Usage watch** workflow (`.github/workflows/usage.yml`) checks every night at 03:17 UTC (08:47
IST) how close the project is to its free-plan limits, and tells the owner before a limit is reached.
It only reads sizes and counts, uses the `BACKUP_DB_URL` secret the backups already use, and costs
about one Actions minute a day (₹0).

Supabase itself only notifies you **after** a free-plan limit is exceeded. A grace period follows,
then restrictions that can make the database read-only or the API refuse requests until the next
billing cycle or an upgrade. This watch is the early warning.

## What it watches

| Check | Limit (free plan, Oct 2026) | Measured from |
|---|---|---|
| Database size | 500 MB (Supabase) | `pg_database_size`, what Supabase counts |
| Edge Function calls this month, projected | 500,000 (Supabase) | Visitor-analytics events so far this month. A lower bound: refused calls, CORS checks, grading and the AI coach are not included. |
| Largest account's cloud storage | `account_bytes` in `ops.limits` (8 MB) | `account_usage` (migration 0015) |
| GitHub artifact storage, snapshot | 500 MB, shared with Packages (GitHub Free) | GitHub API, unexpired artifacts |

The run summary also lists the number of learners, the average account size, today's analytics
events against the daily cap, and the largest tables.

## What happens

| Level | When | What you get |
|---|---|---|
| OK | Every check under 60% | Nothing. The run summary in Actions has the numbers. |
| Notice | Any check at 60% or more | One issue labelled `usage-alert` opens and mentions you, so GitHub emails you and notifies the mobile app. Its description is refreshed every night, which does not notify. |
| Urgent | Any check at 80% or more | When the level first becomes urgent, a comment mentions you again. |
| Back to OK | Every check under 60% again | The issue is commented on and closed. |

The issue's description says what to do for each check that is over 60%.

## What it does not watch: check these monthly

- **Data sent out (egress, 5 GB a month) and the exact Edge Function count:** Supabase dashboard →
  your organization → **Usage**.
- **GitHub Actions minutes** (about 2,000 a month for private repositories on GitHub Free):
  https://github.com/settings/billing/usage. Reading them needs a token with account-wide scope,
  which this workflow deliberately does not have.

## After upgrading a plan

Set these repository variables (Settings → Secrets and variables → Actions → **Variables**), and the
watch measures against the new limits. Leave a variable unset to keep the free-plan value.

| Variable | Example after moving to Supabase Pro |
|---|---|
| `USAGE_DB_LIMIT_MB` | `8000` |
| `USAGE_FUNCTION_CALLS_MONTH` | `2000000` |
| `USAGE_GITHUB_STORAGE_MB` | only if the GitHub plan changes |

After migration 0016, also consider raising the visitor-analytics cap in the SQL editor:
`update ops.limits set value = 50000 where name = 'analytics_events_daily';`

## Run it now

Actions → **Usage watch** → **Run workflow**. Pull requests that change `scripts/ops/`, this
workflow or a migration run the same SQL against a database built from the migrations, and never
open issues.

## Privacy

The snapshot holds sizes and counts only: no email addresses, names or learner content (pinned by
`tests/db/usage-watch.test.ts`). It runs in a read-only transaction.
