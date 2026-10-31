# Database backups and restore drills

**Cost: ₹0.** Uses GitHub Actions minutes included with the account (about 5 minutes a night) and
artifact storage (the encrypted archive, kept 14 days). No database plan change.

## What runs

`.github/workflows/backup.yml`, nightly at 02:41 UTC and on demand (Actions → Backup → Run workflow):

1. **Dump.** `pg_dump` (PostgreSQL 17 client) of the `public` and `ops` schemas, and of
   `auth.users` and `auth.identities`. Those two Auth tables own every learner row and map accounts
   to their sign-in providers. Sessions, refresh tokens and other Auth internals are not dumped;
   they are recreated when people sign in again.
2. **Count.** Exact row counts per table are taken before and after the dump, plus the number of
   policies, RLS-enabled tables and functions.
3. **Encrypt.** The dump and its manifest are tarred and encrypted (`gpg --symmetric`, AES-256)
   with `BACKUP_PASSPHRASE` before anything is uploaded.
4. **Keep.** The encrypted archive is a workflow artifact for 14 days, visible only to people with
   access to this private repository.
5. **Restore drill.** The *encrypted artifact* is decrypted and restored into an empty Postgres 17
   container. Each table must match its count. A table that changed while the dump ran (someone
   saved work) must fall between its before and after counts. Policies, RLS tables and functions
   must match exactly.
6. **Record.** The result goes into `ops.backup_verifications` (migration 0012), with the archive's
   SHA-256 and a link to the run. Later maintenance that removes or compacts data checks
   `ops.backup_verified_within('36 hours')` and refuses to run without a recent successful drill.

On pull requests that touch backups or migrations, the same steps run against a **synthetic
database** built from `supabase/migrations`, so the scripts are tested without production access.

## Set it up (owner, once)

1. **Apply migration `0012_operations.sql`** in the Supabase SQL editor.
2. **Create the connection string.** Supabase dashboard → **Connect** → **Session pooler**. Copy the
   URI and put in the database password. It looks like
   `postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres`. The session pooler
   is needed because GitHub runners have no IPv6 for the direct connection.
3. **Add two repository secrets** to the app repository (Settings → Secrets and variables → Actions):
   - `BACKUP_DB_URL`: the string from step 2.
   - `BACKUP_PASSPHRASE`: a long random passphrase. **Also store it somewhere outside GitHub**, such
     as a password manager. Without it the backups cannot be decrypted.

   Never paste either value into chat or a file.
4. **Run it once by hand:** Actions → Backup → Run workflow. Then check that the run is green and
   that this returns a row:

   ```sql
   select status, verified_at, dump_bytes from ops.backup_verifications order by verified_at desc limit 1;
   ```

## Restore (for real)

1. **Download and decrypt.** Download the `database-backup-<run id>` artifact from the run, then
   decrypt it with `gpg --decrypt backup.tar.gpg > backup.tar && tar -xf backup.tar`.
2. **Restore into a new or test project first, never straight over production.** Use the PostgreSQL
   17 client:
   - restore `auth.dump` (Auth tables);
   - then restore `app.dump` with `pg_restore --no-owner --no-privileges`;
   - then re-apply grants by running the migrations' `grant` statements.
3. **Check before switching anything.** Compare against `manifest.json`, then check sign-in,
   progress, saved work and solution reveals for a test account.

The drill proves steps 1–3 work every night. A full recovery into a Supabase project also needs
the project's API keys and Auth provider settings, which are configuration, not data. Note them
in your password manager.

## Limits

- **Up to 24 hours of changes can be lost.** The backup runs nightly, and saves made after it
  would be lost in a full restore. Learners' browsers keep their own copies of recent work and
  sync them back.
- **Retention is 14 days**, through artifacts. For longer, download monthly archives to private
  storage.
- **Exact counts.** The counts read every row, which is fine at the current size. Revisit this
  when tables reach millions of rows.
