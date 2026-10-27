import { Link } from "react-router-dom";
import { CHAPTERS, DRILLS, TRACK } from "@/content";
import { Badge, Logo } from "@/ui/kit";
import { ThemeToggle } from "@/ui/Layout";
import { AccountButton } from "@/ui/Account";

// An excerpt of what chapter 1 actually shows when the starting code runs (seed 1).
const EXCERPT = [
  { seq: 1, label: "Amara requests 2 seats on Harbour sunset cruise", result: '{"ok":true,"status":"held"}', tone: "neutral" as const },
  { seq: 2, label: "Bo requests 2 seats on Harbour sunset cruise", result: '{"ok":true,"status":"held"}', tone: "neutral" as const },
  { seq: 3, label: "Chidi requests 1 seat on Harbour sunset cruise", result: '{"ok":true,"status":"held"}', tone: "bad" as const },
  { seq: 5, label: "Check seats left on Harbour sunset cruise", result: '{"available":-3}', tone: "bad" as const },
];

export function Landing() {
  return (
    <div className="min-h-full">
      <header className="mx-auto flex max-w-5xl items-center gap-3 px-5 py-4">
        <Logo />
        <span className="font-semibold tracking-tight">AfterMerge</span>
        <nav className="ml-auto flex items-center gap-2 text-sm" aria-label="Main">
          <Link to="/app" className="rounded-md px-2.5 py-1.5 text-muted hover:text-ink">
            Dashboard
          </Link>
          <ThemeToggle />
          <AccountButton />
        </nav>
      </header>
      <main id="main">
        <section className="mx-auto grid max-w-5xl gap-10 px-5 pb-14 pt-10 md:grid-cols-[1.1fr_1fr] md:pt-16">
          <div>
            <Badge tone="accent">Free pilot · runs in your browser</Badge>
            <h1 className="mt-4 text-4xl font-semibold leading-[1.1] tracking-tight md:text-5xl">Practise the engineering decisions your current job never lets you make.</h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted">
              Change a working service, ship it into a simulated environment, and watch what happens when payments arrive twice, events arrive late, dependencies fail halfway and caches go stale. Then compare your fix with
              your first attempt under identical conditions.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link to="/m/ch1" className="inline-flex h-11 items-center rounded-md bg-accent px-5 text-sm font-semibold text-accent-ink hover:brightness-110">
                Try the first incident
              </Link>
              <span className="text-xs text-muted">No account needed. About 15 minutes.</span>
            </div>
          </div>
          <figure className="rounded-xl border border-line bg-panel p-4 shadow-sm" aria-label="Example from chapter 1">
            <figcaption className="mb-3 flex items-center gap-2 text-xs text-muted">
              <span className="font-medium text-ink">Chapter 1 · First launch</span> timeline from the starting code
            </figcaption>
            <ol className="space-y-2">
              {EXCERPT.map((r) => (
                <li key={r.seq} className="rounded-md border border-line px-3 py-2">
                  <div className="flex items-center gap-2 text-[13px]">
                    <span className="font-mono text-[11px] text-muted">#{r.seq}</span>
                    <span>{r.label}</span>
                  </div>
                  <div className={`mt-1 font-mono text-[11px] ${r.tone === "bad" ? "text-bad" : "text-muted"}`}>{r.result}</div>
                </li>
              ))}
            </ol>
            <div className="mt-3 rounded-md bg-bad-soft px-3 py-2 text-xs text-bad">
              <span className="font-semibold">No slot is overbooked</span> — failed. Slot reached 5 accepted seats with capacity 4.
            </div>
          </figure>
        </section>

        <section className="border-y border-line bg-panel">
          <div className="mx-auto grid max-w-5xl gap-8 px-5 py-12 md:grid-cols-3">
            {[
              ["Run it", "Your code handles a scripted sequence of requests, webhooks, retries and failures. Every step, effect and state change is recorded."],
              ["Read the evidence", "Checks state the business rule, show the steps that broke it, and explain why it matters and where to look. No vague scores."],
              ["Fix it and compare", "Edit, rerun, and replay any checkpoint against the same scenario version, seed and starting data."],
            ].map(([t, d]) => (
              <div key={t}>
                <h2 className="text-sm font-semibold">{t}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{d}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-5xl px-5 py-12">
          <h2 className="text-lg font-semibold">{TRACK.title}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">{TRACK.summary}</p>
          <ol className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {CHAPTERS.map((c) => (
              <li key={c.id} className="rounded-lg border border-line bg-panel p-4">
                <div className="text-[11px] text-muted">Chapter {c.number}</div>
                <div className="mt-0.5 font-medium">{c.title}</div>
                <div className="mt-1 text-xs text-muted">{c.focus}</div>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-xs text-muted">Plus {DRILLS.length} daily drills that unlock as you go, each with seeded variations.</p>
        </section>

        <section className="mx-auto max-w-5xl px-5 pb-14">
          <div className="rounded-lg border border-line bg-panel p-5 text-sm">
            <h2 className="font-semibold">What this pilot is, honestly</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
              <li>Free while we learn what is useful. There is no paid plan yet.</li>
              <li>JavaScript runs in QuickJS inside your browser, against simulated services: not a real Node.js server, Docker container or multi-connection PostgreSQL database.</li>
              <li>Results are learning records computed on your device, not verified credentials.</li>
              <li>Progress is saved in this browser. Signing in with GitHub, where available, syncs it to your account.</li>
            </ul>
          </div>
        </section>
      </main>
      <footer className="border-t border-line px-5 py-5 text-xs text-muted">
        <div className="mx-auto max-w-5xl">AfterMerge pilot. Tidewater Tours and every customer in the scenarios are fictional.</div>
      </footer>
    </div>
  );
}
