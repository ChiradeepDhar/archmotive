# Free deployment (Netlify)

Checked on 2026-10-27 against Netlify's pages. Re-check before relying on these numbers.

## What the Free plan allows

- Commercial projects are allowed on Free ("you can deploy commercial projects, personal sites…").
- New accounts use credit-based pricing: **300 credits per month**, a hard limit, no recharge, never charged.
- Credit costs relevant to AfterMerge (static site, no functions):
  - Production deploy: 15 credits each. Draft deploys, deploy previews, branch deploys and failed deploys are not metered.
  - Web bandwidth: 20 credits per GB.
  - Web requests: 2 credits per 10,000.
- When a free site exceeds its limits it is suspended for the rest of the calendar month unless the account upgrades.
  The site does not start charging automatically.

### Rough budget for the pilot

A first workspace visit downloads about 1.2 MB compressed (app shell, Monaco, QuickJS). Later visits are mostly
cached (`/assets/*` is immutable). With four production deploys a month (60 credits), the remaining 240 credits
cover roughly 12 GB of bandwidth, on the order of several thousand first-time workspace visits. Use draft deploys
for testing; they are free.

## First deployment (2026-10-27)

The first build was published with an anonymous, claimable deploy:

```bash
npx netlify-cli deploy --allow-anonymous --dir dist --no-build --prod
```

Anonymous sites are password-protected and must be claimed into a Netlify account within 60 minutes, otherwise
Netlify removes them. The claim link is printed by the command.

## Normal deployments (after claiming or with your own account)

```bash
npx netlify-cli login                    # opens Netlify in your browser to authorise the CLI
npx netlify-cli link                     # link this folder to the claimed site
npx netlify-cli deploy --build            # free draft deploy: check the draft URL
npx netlify-cli deploy --build --prod    # 15 credits: publish to the live address
```

`netlify.toml` sets the build command, publishes `dist/`, rewrites client routes to `index.html`, and sends a
Content-Security-Policy. `vite preview` reads the same policy, so `npm run build && npm run preview` reproduces it
locally.

## Verified locally before deploying

- Production build served with the deployed CSP: QuickJS runner, Monaco editor and TypeScript Workers start;
  chapter 1 runs and grades (2/6 checks on the starter code); no console errors.
- Refreshing a deep link (`/m/ch3`) returns the app (SPA rewrite).

Not yet verified on the live URL: headers and behaviour behind Netlify's password page, which is removed once the
site is claimed.

## Recovery

- Suspended for exceeding Free limits: the site returns next calendar month, or after upgrading.
- Learner data is stored in each visitor's browser (IndexedDB), so hosting suspension does not delete progress.
  Settings → Export gives visitors a JSON copy.
