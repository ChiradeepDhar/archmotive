# Accounts and sync: Supabase setup

Archmotive works without accounts: everything stays in the browser. These steps switch on GitHub sign-in and cloud
sync, on Supabase's free plan. About 20 minutes, once. Every step needs your own accounts, so they are yours to do.

Free plan limits as checked on 2026-10-27: 500 MB database, 50,000 monthly active users, 5 GB egress a month, no
backups, and projects pause after one week without activity ([Supabase pricing](https://supabase.com/pricing)).

## 1. Create the project

1. Sign up at <https://supabase.com/dashboard> and create a new project on the **Free** plan.
2. **Name:** `aftermerge`. **Region:** the one nearest your learners (for India, Mumbai).
3. **Database password:** generate a strong one and keep it in a password manager. The app never needs it.

## 2. Create the tables and security policies

1. Dashboard → **SQL Editor** → **New query**.
2. Paste the whole of `supabase/migrations/0001_learner_data.sql` and click **Run**.
3. Check **Table Editor**: four tables (`workspaces`, `checkpoints`, `runs`, `progress`), each marked **RLS enabled**.
4. Check **Advisors → Security Advisor**: it should report no tables without row-level security.

What the migration guarantees, and the tests that prove it (`tests/db/rls.test.ts`, run in CI on real PostgreSQL):

- Signed-in users reach only their own rows; another user's rows are invisible and cannot be changed or deleted.
- Signed-out visitors (`anon`) have no access to any table.
- Checkpoints and run summaries cannot be edited once written; `TRUNCATE` is not granted.
- Size limits per record, and pruning to the newest 50 runs and 30 automatic checkpoints per workspace.
- `delete_current_user()` deletes only the caller's account and, by cascade, all of its data.

## 2b. Content registry and Premium

Run these the same way, in order, after `0001`:

1. `supabase/migrations/0002_content_registry.sql`: the exercise catalog, revisions, kits, answer keys (server-only)
   and the `content_publisher` role.
2. `supabase/migrations/0003_premium_ai.sql`: entitlements, the early-access list and the AI coach's spending caps.
   Apply `0004_advisor_followups.sql` afterward for its security policy updates.
   Visitor analytics and RBAC: apply migrations `0005` through `0008`, then follow
   [VISITOR_ANALYTICS.md](VISITOR_ANALYTICS.md) and [RBAC.md](RBAC.md). Only the single `admin` role has
   `analytics.read`; other signed-in users default to `learner` and see no analytics controls or page.
   Solutions: apply `0009_solution_reveals.sql`. It adds editorials to `exercise_solutions`, the
   `solution_reveals` record, and `reveal_solution()`, the only way a browser gets an answer key: signed in,
   recorded once, at most 30 new reveals per user per day. Apply it before deploying the app version with the
   Solution button, and before merging content that publishes editorials.
   Repository labs: apply `0010_repository_labs.sql` after 0009 and before content that publishes labs. It adds
   the `lab` exercise kind and `level`, the `repo` content module kind, lab workspace keys, owner-only
   `lab_submissions`, and lets `reveal_solution()` count a passing lab submission as solved.
3. Give the publisher a password. Generate a long random one in your password manager, then in the SQL editor run
   `alter role content_publisher with password '<the password>';`. Do not paste it anywhere else.
4. **Project Settings → Database → Connection string → Session pooler**: copy the URI and change its user to
   `content_publisher.<project-ref>` and its password to the one above. In
   <https://github.com/ChiradeepDhar/aftermerge-content/settings/secrets/actions> add it as **`CONTENT_DB_URL`**.
   (Optional: download the CA certificate from the same page and add its text as **`CONTENT_DB_CA`**, so the
   publisher also verifies the server.)

Then push to `aftermerge-content` (or re-run its **Content** workflow): it validates and publishes every exercise.
Check **Table Editor → exercises**: 21 rows, all published. See `docs/CONTENT_ARCHITECTURE.md` and `docs/AI_COACH.md`.

## 3. Create a GitHub OAuth app

1. In Supabase: **Authentication → Sign In / Providers → GitHub**. Copy the **Callback URL** shown there; it looks
   like `https://<project-ref>.supabase.co/auth/v1/callback`.
2. In GitHub: **Settings → Developer settings → OAuth Apps → New OAuth App**.
   - Application name: `Archmotive`
   - Homepage URL: `https://archmotive.pages.dev`
   - Authorization callback URL: the Supabase callback URL from step 1
3. **Register application**, then **Generate a new client secret**. Copy the Client ID and the secret.

Archmotive asks GitHub only for the user's identity and email; it requests no access to repositories.

## 4. Switch on GitHub sign-in in Supabase

1. **Authentication → Sign In / Providers → GitHub**: enable it, paste the Client ID and Client Secret, **Save**.
2. **Authentication → Sign In / Providers → Email**: switch it **off**. GitHub is the only way in, so there are no
   passwords to steal and no sign-up emails to abuse.
3. **Authentication → URL Configuration**:
   - Site URL: `https://archmotive.pages.dev`
   - Redirect URLs (add each):
     - `https://archmotive.pages.dev/auth/callback`
     - `https://*.archmotive.pages.dev/auth/callback` (preview deployments)
     - `http://localhost:5173/auth/callback` (local development)
4. **Authentication → Rate Limits**: tighten as below.

| Limit | Recommended |
| --- | --- |
| Token refreshes per 5 minutes per IP | 50 |
| Sign-ups and sign-ins per 5 minutes per IP | 5 |

## 5. Give the build the public URL and key

1. Supabase: **Project Settings → API Keys**. Copy the **publishable** key (`sb_publishable_…`) or the legacy
   **anon** key. **Never** the secret or `service_role` key: it bypasses row-level security, and the app refuses to
   start sync if it sees one.
2. Supabase: **Project Settings → Data API** (or API): copy the **Project URL**.
3. GitHub: <https://github.com/ChiradeepDhar/aftermerge/settings/variables/actions> → **Variables** tab →
   **New repository variable**:
   - `SUPABASE_URL`: the Project URL
   - `SUPABASE_ANON_KEY`: the publishable or anon key

These are variables, not secrets, because both values are public by design.

## 6. Deploy and try it

1. GitHub → **Actions → CI → Run workflow** on `main` (or push any commit).
2. Open <https://archmotive.pages.dev>, click **Sign in with GitHub**, approve, and you return signed in.
3. If you had worked as a guest in that browser, a banner offers to move that work into your account. An existing
   account project is never overwritten: the guest code becomes a checkpoint instead.

For local development, copy `.env.example` to `.env.local` and fill in the same two values.

## 7. Add Google sign-in (optional)

The sign-in dialog asks Supabase which providers are on, so the **Continue with Google** button appears as soon
as Google is enabled; no rebuild or deploy is needed. Google sign-in is free.

1. <https://console.cloud.google.com/projectcreate>: create a project named `aftermerge` (no billing needed).
2. **APIs & Services → OAuth consent screen** (Google Auth Platform → **Branding**):
   - **App name** `Archmotive`, **User support email** your address, **Audience: External**, your contact email.
   - Don't upload a logo: a logo triggers Google's brand verification. Scopes: leave the defaults (`openid`,
     `email`, `profile`). These are not sensitive, so no verification is needed.
   - **Authorised domains**: `supabase.co` and `pages.dev`.
3. **Clients → Create client** (or **Credentials → Create credentials → OAuth client ID**): type **Web
   application**, name `Archmotive web`.
   - **Authorised JavaScript origins**: `https://archmotive.pages.dev`
   - **Authorised redirect URIs**, both:
     - `https://archmotive.pages.dev/auth/google` (step 6)
     - the **Callback URL** shown in Supabase under **Authentication → Sign In / Providers → Google** (it looks
       like `https://<project-ref>.supabase.co/auth/v1/callback`), used until step 6 is done
   - **Create**, then copy the **Client ID** and **Client secret**. Keep the secret in your password manager.
4. **Audience** (or **OAuth consent screen**): click **Publish app** so anyone can sign in, not only test users.
5. Supabase: **Authentication → Sign In / Providers → Google**: enable it, paste the Client ID and Client secret,
   **Save**. Leave **Skip nonce checks** off.
6. **Show this site's name on Google's screen.** With only steps 1–5, Google says "to continue to
   <project-ref>.supabase.co", because Google returns to Supabase. To have Google return to this site instead
   (free; a Supabase custom domain would cost money), add the **Client ID** (public, not the secret) as a GitHub
   repository variable: **Settings → Secrets and variables → Actions → Variables → New repository variable**,
   name `GOOGLE_CLIENT_ID`. The next deploy picks it up. Google then sends a signed ID token back to
   `/auth/google`, and Supabase verifies its signature, audience and nonce (`src/app/googleSignIn.ts`). Without
   the variable, sign-in keeps working through Supabase's callback.

**One person, one account.** Supabase links Google and GitHub sign-ins that share a verified email to the same
user, so progress, Premium and the admin role carry over. Someone whose Google and GitHub emails differ gets two
separate accounts.

## How sync behaves

- Every change is saved in the browser first, then queued and uploaded. The queue survives reloads and offline periods.
- The top bar shows Synced, Syncing, Offline (saved here) or Sync problem.
- If the same code was edited on two devices before syncing, this device's version is kept and the other is saved as a
  checkpoint named "Changes from another device".
- Progress from several devices is merged: no completion is lost and XP is recomputed, never double-counted.
- Run summaries sync; full run details stay on the device that ran them, to keep the database small.
- Signing out can also remove the account's copy from the device (recommended on shared computers).
- Settings → Delete account removes the account and all its data permanently.

## Operating notes

- **Pausing:** a free project with no activity for a week is paused. Real use prevents it; the week 4 nightly backup
  job will also keep it active.
- **Backups:** the free plan has none. Until the nightly encrypted backup exists (week 4), use Settings → Export.
- **Leaked key:** only the public key ships to browsers. If a secret key ever leaks, rotate it in Supabase → Project
  Settings → API Keys and follow `SECURITY.md`.
