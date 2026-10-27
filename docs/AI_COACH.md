# Premium and the AI coach

The coach is a Premium feature. It reads the exercise, the learner's code and their latest run, then coaches:

- **Hint ladder.** Rung 1 is a nudge, rung 2 says where to look, rung 3 explains the concept. It never writes the fix
  for a failing exercise.
- **Explain this step:** why the service answered the way it did where it broke.
- **Review my solution**, once it passes: what is solid, the risks the checks do not cover, and the trade-offs
  against the known approaches.
- **Editorial**, once it passes: the reference and an alternative approach. No model is involved, so it costs nothing.

## Cost: $0 until you switch it on

| State | What happens | Cost |
| --- | --- | --- |
| Function not deployed | Coach tab explains it is not available | $0 |
| Deployed, no API key | Editorials work; coach replies say "not switched on yet" | $0 |
| `ANTHROPIC_API_KEY` + `AI_ENABLED=true` | Coach replies, within the caps below | about 5¢ per hint, about 8¢ per review |

Model: **Claude Opus 5.5**, with adaptive thinking, `effort: "medium"`, and prompt caching for the coaching
policy and the exercise (one-hour cache). Server-side refusal fallback is on (`fallbacks: "default"`). Each request
reserves its worst case in Postgres first, then settles the real cost, so these caps hold even under concurrency:

| Cap | Default | Change with function secret |
| --- | --- | --- |
| Replies per learner per day (UTC) | 25 | `COACH_DAILY_REQUESTS` |
| Replies per learner per month | 100 | `COACH_MONTHLY_REQUESTS` |
| Total spend per day, all learners | $2 | `COACH_DAILY_BUDGET_USD` |
| Gap between one learner's requests | 4 s | (code) |

**Also set a hard cap at Anthropic:** buy prepaid credits (for example $5) with **auto-reload off**. When the
credits run out, the coach stops; nothing else is billed.

## Switching it on

1. Supabase: **Account → Access Tokens → Generate new token**. In GitHub (`aftermerge` repo): add it as the secret
   **`SUPABASE_ACCESS_TOKEN`**, and add the variable **`SUPABASE_PROJECT_REF`** (the id in your project URL).
   The **Functions** workflow then deploys the coach on every change (or run it by hand).
2. When you decide to spend: <https://console.anthropic.com> → **Billing**: add prepaid credits, auto-reload off.
   **API Keys → Create key**.
3. Supabase: **Edge Functions → coach → Secrets** (or **Project Settings → Edge Functions**): add
   `ANTHROPIC_API_KEY` and `AI_ENABLED` = `true`. To switch it off at once, set `AI_ENABLED` to `false`.

## Granting Premium (early access; payments are not live)

In the SQL editor, with the learner's user id from **Authentication → Users**:

```sql
insert into public.entitlements (user_id, plan, source, valid_until, note)
values ('<user-id>', 'premium', 'pilot', now() + interval '90 days', 'early access')
on conflict (user_id) do update set valid_until = excluded.valid_until, source = excluded.source;
```

To see who asked for early access: `select u.email, i.created_at from public.premium_interest i join auth.users u on u.id = i.user_id order by 2;`
To see spend: `select * from public.ai_budget order by day desc;` and `select day, sum(requests), sum(cost_microusd)/1e6 as usd from public.ai_usage group by 1 order by 1 desc;`

When payments arrive, a payment provider's webhook (an Edge Function using the service role) writes
`entitlements` with `source = 'payment'`. Nothing else changes.

## Privacy and safety

- The learner's code, run summary and question are sent to Anthropic to write each reply. Archmotive stores only
  counts and costs (`ai_usage`), never code or questions. The Premium page and Coach tab say so.
- Learner text is placed in delimited data blocks, and the coaching policy treats it as data, never as
  instructions. Replies are shown as plain text, never as HTML.
- Answer keys reach the model only for reviews of a passing solution, and reach the learner only in editorials
  after a reported pass. Grading happens in the learner's browser, so a "pass" is self-reported: a learner who fakes
  it only spoils their own practice.
- The function accepts only `https://archmotive.pages.dev`, its preview subdomains and localhost, and only
  signed-in learners. The cost functions `ai_reserve` and `ai_settle` are executable only by the service role.
