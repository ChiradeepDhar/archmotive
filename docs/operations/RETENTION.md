# Retention

`ops.retention_runs` records every run of the retention job. **Cost: ₹0.**

## What the job does and doesn't do

The job is `ops.run_retention(batch, dry_run)`, from migration `0016_retention.sql`.

| Data | Rule | Kept |
|---|---|---|
| Lab submission payloads | Failed or platform-error: compacted after 7 days. Passed: after 30 days. The patch is cleared and check details shrink to id + status. | The row, verdict, patch SHA-256, write-up and timestamps. The first pass is in `user_problem_state`. |
| Run check details | Cleared after 14 days. Runs are already pruned to 50 per workspace. | Verdict, counts, scenario and seed. |
| Sync tombstones | Deleted after 90 days. | (A device offline for longer than that may re-upload a pruned run; the server prunes it again.) |
| Visitor analytics | Raw views after 2 days; daily, visitor and budget rows after 30 days (the windows of migration 0008). | Nothing beyond those windows. |

**It never touches** workspaces, checkpoints, progress, solution reveals, first passes, entitlements or accounts.

**Safety rules:**
- **Backup gate.** Anything other than a dry run is **refused** unless a backup restore drill succeeded in the last 36 hours (`ops.backup_verifications`, written by the Backup workflow; see `BACKUPS.md`). A refusal is recorded too.
- **Small batches.** Each class handles at most `batch` rows per run (1–5,000), with a 2 s lock timeout and a 60 s statement timeout.
- **One run at a time.** A second concurrent call fails fast.
- **Safe to repeat.** Re-running after a crash only touches rows that are still eligible.

## Running it (owner, SQL editor)

1. **Preview.** This changes nothing, and is recorded as a dry run:

   ```sql
   select ops.run_retention(300, true);
   ```

   It returns counts and bytes per class. Share only those numbers.
2. **Make sure the latest Backup workflow run is green:**

   ```sql
   select status, verified_at from ops.backup_verifications order by verified_at desc limit 1;
   ```

3. **Run one batch:**

   ```sql
   select ops.run_retention(300, false);
   ```

   Repeat it until the counts reach 0, or leave it to the schedule.
4. **History:**

   ```sql
   select * from ops.retention_runs order by id desc limit 10;
   ```

## Schedule (after the first successful drill and manual run)

1. **Turn on the extension.** Supabase dashboard → Database → Extensions → enable **pg_cron**. It's free and included in the plan.
2. **Schedule the job** in the SQL editor:

   ```sql
   select cron.schedule('archmotive-retention', '23 3 * * *', 'select ops.run_retention(500, false)');
   ```

   It runs at 03:23 UTC, after the 02:41 UTC backup. If a night's drill failed, the job refuses, records the refusal, and tries again the next night.
3. **To stop it:**

   ```sql
   select cron.unschedule('archmotive-retention');
   ```

If pg_cron was already on when migration 0016 was applied, the migration scheduled the job itself.

## Space

Compacting and deleting rows makes space reusable; it doesn't shrink the database file straight away. Autovacuum handles that. Don't run `VACUUM FULL` on production as a fix for a full database: it locks tables and needs free space to rewrite them.
