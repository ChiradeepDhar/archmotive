# Private visitor analytics

The owner-only `/analytics` page shows active browsers in the last five minutes, unique visitors today / 7 / 30 UTC calendar days, today's page views, a seven-day chart and page activity. The frontend, database migration and collector are implemented; production collection must be enabled with the setup below. There is no invented sample data or historical backfill.

## Activate on the existing Supabase project

1. Apply migrations `0005_visitor_analytics.sql` through `0008_bound_analytics_storage.sql` in order after `0001`–`0004`. Applying SQL is separate from deploying an Edge Function; the workflows do not migrate the production database automatically. `0007` replaces analytics-specific membership with central `admin` / `learner` roles and the `analytics.read` permission. Existing ownership migrates automatically. See [RBAC.md](RBAC.md).
2. If an admin has not already been assigned, sign in through GitHub using the verified admin email. A trusted operator then assigns that existing account:

   ```sql
   select public.set_application_admin('YOUR-VERIFIED-GITHUB-EMAIL');
   ```

   Personal activation SQL is prepared in the Git-ignored `.private/activate-analytics-owner.sql`; the email is absent from the frontend. The server resolves exactly one confirmed GitHub-backed Auth account and assigns its immutable user UUID the sole `admin` role. All other users default to `learner`. Only a trusted operator/service role can assign roles, and assigning a new admin demotes the previous one. App users cannot self-promote through an email or profile field. To revoke admin access, a trusted operator changes that user's role to `learner` in `public.user_roles`. Keep GitHub as the only sign-in provider as described in [SUPABASE_SETUP.md](SUPABASE_SETUP.md). [Supabase users documentation](https://supabase.com/docs/guides/auth/users)
3. In **Edge Functions → Secrets**, configure:

   | Server secret | Value |
   | --- | --- |
   | `ANALYTICS_ENABLED` | `true` |
   | `ANALYTICS_HASH_SECRET` | A newly generated random secret with at least 32 characters; keep it server-side |
   | `ANALYTICS_ALLOWED_ORIGINS` | Optional exact comma-separated origins; defaults to `https://archmotive.pages.dev` |

   Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the function. Never put the hash secret or a service-role key into a `VITE_` variable or browser code. Keep the hash secret stable; changing it makes returning browsers appear new.
4. Deploy the `visits` function. The existing **Functions** GitHub workflow now deploys both `coach` and `visits`, using the existing `SUPABASE_ACCESS_TOKEN` secret and `SUPABASE_PROJECT_REF` variable. It also supports **Run workflow**. Alternatively, from this repo:

   ```sh
   supabase functions deploy visits --project-ref YOUR_PROJECT_REF
   ```

   `supabase/config.toml` deliberately makes **only** the `visits` collector public (`verify_jwt = false`), so signed-out visitors can be counted. This does not make analytics reports public or change the coach's authentication. [Supabase function configuration](https://supabase.com/docs/guides/functions/function-configuration)
5. In GitHub **Settings → Secrets and variables → Actions → Variables**, set `ANALYTICS_ENABLED=true`. The CI build maps it to `VITE_ANALYTICS_ENABLED`. `ANALYTICS_HOSTS` optionally specifies exact hostnames; the default is `archmotive.pages.dev`. For a direct Cloudflare build, set `VITE_ANALYTICS_ENABLED=true` and, optionally, `VITE_ANALYTICS_HOSTS` in its build environment. Build and deploy the frontend normally.
6. Visit the production homepage, then sign in as the appointed owner and open `/analytics`. Only the owner sees an **Analytics** navigation item and an **Open analytics** link in Settings. Signed-out visitors and other learners see the generic page-not-found screen on a direct visit and cannot fetch a report directly. If owner access is revoked, the next rejected report refresh clears the displayed report and rechecks access.

Keep preview and local hosts excluded from production collection. `vite preview` serves frontend files, not Supabase Edge Functions; it can show the page but cannot simulate a production collector automatically.

## Meaning of the numbers

- **Unique visitor:** one random persistent browser identifier, HMACed with a server-only secret before storage in the database. It is not an account or proof of an individual human. Multiple devices, private browsing, clearing storage and automated traffic affect this estimate.
- **Today:** current UTC calendar day. Seven-day and thirty-day totals count distinct browsers across the whole period, including today; they do not sum daily unique counts. A heartbeat after midnight counts activity on the new day without inventing a page view.
- **Active now:** one browser seen on a visible page within the last five minutes. A closed or hidden tab ages out rather than being removed instantly. Multiple tabs sharing the same browser ID count once; live page activity shows that browser's last reported page.
- **Page view:** a visible page load or pathname change. Search filters, query strings and hash changes do not create new views. Periodic heartbeats update activity without increasing page views. Retries reuse an event ID and are deduplicated in Postgres.
- **Freshness:** visible browsers send a heartbeat about every 4 minutes (jittered, so tabs do not ping together), inside the report's five-minute "active now" window; views are sent as they happen. The owner report polls every 15 seconds while visible. This is near-real-time activity, not an exact live connection count. Each report shows its server-generated update time. Failures display unavailable or stale states instead of zeroing a previously loaded report.
- **Coverage:** counts start with activation. No past traffic is imported from Cloudflare. Offline visits, blocked requests, privacy signals and opted-out browsers are excluded. It is not a fraud-resistant audience measurement system.

## Privacy and access

The visitor collector receives only a random browser ID, random event ID, coarse page name and view/heartbeat flag. It sends no Supabase session token. It does not collect source code, notes, email, account ID, referrer, raw IP, query string, hash or exercise identifier. All coding workspaces are grouped under `/m/:incident`, every Academy page under `/system-design` and every repository lab under `/lab/:lab` (migration 0014); lesson, lab and exercise names are never sent. `/analytics`, `/auth/callback` and unknown routes are excluded.

When a daily allowance is spent (1,000 browsers or 10,000 events per UTC day, or 500 views for one browser), the collector answers `429` with `{"reason":"daily"}` and a `Retry-After` until UTC midnight, and every tab of that browser stops sending until then. Throttling (`{"reason":"throttled"}`, `Retry-After: 30`) only delays the next request. Busy days are therefore undercounted; the report says so.

Do Not Track and Global Privacy Control prevent collection. Settings → Your data → Visitor measurement lets a browser opt out, removes its local visitor ID and stops future sends. Blocked local storage causes collection to be skipped instead of creating a new visitor for every tab. Opt-out does not retroactively erase already aggregated activity. The browser identifier stays on the device until removed; activity tables cover the most recent 30 UTC calendar days. Older rows are removed on the first accepted request of each UTC day. If collection stops entirely, run an equivalent cleanup before resuming or schedule it yourself; cleanup is not a separate cron job.

Database tables use row-level security with `has_permission('analytics.read')`. Anonymous callers and learners cannot read analytics. Clients cannot edit roles, assign permissions, overwrite counts, or invoke `analytics_record`. The collector uses a service-role-only, security-invoker write function with a fixed empty search path. Reports run as the authenticated caller with the same permission check. [Supabase database function privileges](https://supabase.com/docs/guides/database/functions)

The collector accepts exact configured origins and bounded, validated request bodies. Browser bursts are throttled and page views are limited to 500 per browser per UTC day. Because origin checks and browser IDs are not bot authentication (a script can spoof both, and a fresh ID defeats per-browser limits), the database also bounds what scripted traffic can store (`0008`): at most 1,000 distinct browsers counted per UTC day (browsers already counted keep counting), at most 10,000 accepted events per day (50,000 before migration 0016), and raw view events kept for 2 days (retry de-duplication only; reports use daily totals, which keep 30 days). Worst-case storage is about 80 MB of the free plan's 500 MB, so analytics can never fill the database learners depend on. Every event is one call to the `visits` Edge Function, and the free plan includes 500,000 calls a month: 10,000 events a day is about 310,000 a month, which leaves room for refused calls, CORS preflights and grading. Both caps live in `ops.limits` (`analytics_events_daily`, `analytics_browsers_daily`), so after moving to a paid plan raise them in the SQL editor, for example `update ops.limits set value = 50000 where name = 'analytics_events_daily';`. The nightly usage watch (`docs/operations/USAGE_ALERTS.md`) reports the month's events against the allowance. This is analytics, not evidence for billing, prizes or competitive scores. At larger traffic volumes, put a managed rate limit in front of ingestion and review the caps and database load. Provider infrastructure may maintain its own request logs independently of the application's analytics tables.

## Verify after deployment

1. Open the homepage twice in the same browser: page views increase, unique browsers stay at one for that browser.
2. Open another page; its row appears. Let the page sit: active presence updates without new page views.
3. Use a separate browser profile with measurement allowed: unique and active counts increase. A second tab in the same profile should not create a second unique browser.
4. Close both profiles and wait five minutes: their active count expires. Today's visitor count remains.
5. Sign in as an ordinary learner: no Analytics navigation item, and the report RPC returns an authorization error.
6. Opt out in Settings: no more collector requests from that browser, and its local visitor ID is removed.

Automated checks cover owner authorization, self-promotion denial, client-write denial, idempotency, repeat visitors, UTC day windows, activity expiry, retention cleanup, privacy signals, route redaction and budgets. Production credentials and configuration still require the activation steps above.
