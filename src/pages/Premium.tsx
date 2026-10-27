import { Link } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { usePremium } from "@/app/premium";
import { Badge, Button, Panel } from "@/ui/kit";

const FREE = [
  "Every chapter and daily drill in the track",
  "Real code in the editor, run against simulated production",
  "The incident replay: watch your service step by step",
  "Seeded variations, checkpoints and replay comparisons",
  "Progress synced across your devices",
];

const PREMIUM = [
  "AI coach: a three-rung hint ladder that never hands you the fix",
  "Explain any step: why your service answered the way it did",
  "Senior-engineer review once your solution passes",
  "Editorials: the reference and an alternative approach, after you pass",
  "Premium tracks as they are released",
];

export function Premium() {
  const { account, cloud, openSignIn } = useApp();
  const signedIn = !!account && !account.expired;
  const status = usePremium(signedIn ? account!.id : null);

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-5 py-8">
      <div>
        <Badge tone="accent">Early access</Badge>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Premium</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          AfterMerge stays free for practice. Premium adds a coach that has read your code and your run, and editorials once you have solved an
          exercise. It is not on sale yet: we are opening it to early users first.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel className="p-5">
          <h2 className="font-semibold">Free</h2>
          <ul className="mt-3 space-y-1.5 text-sm">
            {FREE.map((f) => (
              <li key={f}>✓ {f}</li>
            ))}
          </ul>
        </Panel>
        <Panel className="border-accent/50 p-5">
          <h2 className="font-semibold">Premium</h2>
          <p className="text-xs text-muted">Everything in Free, plus:</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {PREMIUM.map((f) => (
              <li key={f}>✦ {f}</li>
            ))}
          </ul>
          <div className="mt-5">
            {!cloud ? (
              <p className="text-xs text-muted">Premium is part of the online version of AfterMerge.</p>
            ) : !signedIn ? (
              <Button variant="primary" onClick={() => openSignIn("coach")}>
                Sign in to join early access
              </Button>
            ) : status.loading ? (
              <p className="text-xs text-muted">Checking your plan…</p>
            ) : status.premium ? (
              <p role="status" className="rounded-md bg-ok-soft p-3 text-sm text-ok">
                Premium is active on your account{status.validUntil ? ` until ${new Date(status.validUntil).toLocaleDateString()}` : ""}. Open any exercise and use the
                Coach tab.
              </p>
            ) : status.interested ? (
              <p role="status" className="rounded-md bg-ok-soft p-3 text-sm text-ok">
                You are on the early-access list. We will switch Premium on for your account when your place comes up.
              </p>
            ) : (
              <Button variant="primary" onClick={status.registerInterest}>
                I'd use this: add me to early access
              </Button>
            )}
          </div>
        </Panel>
      </div>

      <Panel className="p-5 text-sm">
        <h2 className="font-semibold">How the coach works</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
          <li>It sees the exercise, your code and your latest run, and cites the timeline steps it is talking about.</li>
          <li>It is built to make you think: hints get more specific one rung at a time, and it will not write the fix for a failing exercise.</li>
          <li>Up to 25 replies a day and 100 a month during early access.</li>
          <li>Your code and run are sent to Anthropic to write each reply. AfterMerge stores only how many replies you used, never your code or questions.</li>
        </ul>
        <p className="mt-3">
          <Link to="/practice" className="text-accent underline">
            Back to practice
          </Link>
        </p>
      </Panel>
    </div>
  );
}
