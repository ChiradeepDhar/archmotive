# Free deployment

AfterMerge runs at $0 a month until revenue justifies paid services. The full plan, including when to start paying,
is in the "Zero-cost launch plan" tab of the architecture doc. This file covers hosting and the deploy pipeline.

Checked on 2026-10-27 against the providers' pages. Re-check before relying on these numbers.

## Why Cloudflare Pages

| Host | Free plan, as checked | Fit |
| --- | --- | --- |
| Cloudflare Pages | Static requests free and unlimited; 500 builds a month; 20,000 files; 25 MiB per file; free SSL, CDN and DDoS protection | Primary host |
| Netlify | 300 credits a month; each production deploy costs 15; bandwidth 20 credits per GB | Works (`netlify.toml` kept), but deploys eat the allowance |
| Vercel Hobby | Non-commercial use only | Not usable for this product |

Sources: [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/),
[Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) ("Requests to static assets
are free and unlimited"), [Netlify credit-based plans](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/),
[Vercel Hobby plan](https://vercel.com/docs/plans/hobby).

## Live site

Production: **https://aftermerge.pages.dev** (first deployed 2026-10-27 by CI run 40491700042).

Verified on the live site after the first deploy:

- `/`, `/m/ch3`, `/app` and `/practice` return 200 (single-page routing works on refresh).
- All eight headers from `public/_headers` are served, including the Content-Security-Policy.
- `/assets/*` is served with `Cache-Control: public, max-age=31536000, immutable`.
- `http://` redirects to `https://`.
- Chapter 1 runs end to end in the browser (QuickJS Worker under the live CSP), with no console errors.

## How deploys work

1. Every push and pull request runs `.github/workflows/ci.yml`: typecheck, 242 engine and content tests, build.
2. Only if all of that passes, the `deploy` job publishes the same build with Wrangler (pinned in `package-lock.json`):
   - a push to `main` updates production at `https://aftermerge.pages.dev` (or the name Cloudflare assigns if that is
     taken);
   - any other branch or pull request gets its own preview URL.
3. Security headers come from `public/_headers`, which Cloudflare Pages, Netlify and `vite preview` all read.
4. Single-page routes (`/app`, `/m/ch3`) work on refresh because Cloudflare Pages serves `index.html` for unknown paths
   when the site has no `404.html`.

Until the two secrets below exist, the deploy job prints a notice and skips; CI still passes.

## One-time setup (you, about 10 minutes)

These steps need your own accounts, so they are yours to do.

1. **Cloudflare account.** Sign up at <https://dash.cloudflare.com/sign-up> (free plan).
2. **Account ID.** Dashboard → Workers & Pages → the Account ID shown in the right-hand panel. Copy it.
3. **API token.** My Profile → API Tokens → Create Token → Custom token:
   - Permissions: **Account → Cloudflare Pages → Edit** (nothing else).
   - Account resources: include only your account.
   - Set an expiry (for example 1 year) and put a calendar reminder to roll it.
4. **GitHub secrets.** In <https://github.com/ChiradeepDhar/aftermerge/settings/secrets/actions> add:
   - `CLOUDFLARE_API_TOKEN`: the token from step 3.
   - `CLOUDFLARE_ACCOUNT_ID`: the ID from step 2.
5. **First deploy.** GitHub → Actions → CI → Run workflow (on `main`). The deploy job creates the `aftermerge` Pages
   project and prints the live URL.

Never paste the token into chat, an issue, a commit or a `.env` file that is committed.

## After the first deploy

- Check the headers on the live site, for example with <https://securityheaders.com>.
- Open `/m/ch1` directly and refresh, to confirm single-page routing.
- Cloudflare dashboard → Workers & Pages → aftermerge → Settings: confirm the production branch is `main`.

## Recovery

- **Bad deploy:** Cloudflare dashboard → Workers & Pages → aftermerge → Deployments → roll back to the last good one.
- **Leaked token:** roll it in Cloudflare (My Profile → API Tokens), update the GitHub secret, review recent deployments.
- **Learner data:** stored in each visitor's browser (IndexedDB) until accounts arrive in week 2, so hosting problems do
  not delete progress. Settings → Export gives visitors a JSON copy.

## Earlier experiment

On 2026-10-27 the first build was also published as an anonymous, claimable Netlify site. Unclaimed anonymous sites are
removed after 60 minutes; Cloudflare Pages replaces it as the host.
