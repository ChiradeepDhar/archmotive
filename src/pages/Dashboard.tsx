import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { Catalog } from "@/content";
import { useApp } from "@/app/AppContext";
import { useContent } from "@/app/ContentContext";
import { CatalogGate } from "@/ui/ContentState";
import { MILESTONES, XP_RULES, currentChapter, dailyRecommendation, dateKey, isChapterUnlocked, observeConcepts, weekKeys } from "@/app/progress";
import { db, type RunRec } from "@/app/store";
import { Badge, Button, Panel, StatusIcon, cx } from "@/ui/kit";

export function Dashboard() {
  return (
    <CatalogGate>
      <DashboardInner />
    </CatalogGate>
  );
}

function DashboardInner() {
  const { owner, progress, prefs, ready, gated, account, openSignIn } = useApp();
  const content = useContent();
  const catalog = content.catalog as Catalog;
  const chapters = content.chapters;
  const track = catalog.tracks[0];
  const [runs, setRuns] = useState<RunRec[] | null>(null);
  const [params] = useSearchParams();
  useEffect(() => {
    db.allRuns(owner).then(setRuns);
  }, [owner, progress]);

  const now = Date.now();
  const today = dateKey(now, prefs.timeZone);
  const week = weekKeys(today);
  const current = currentChapter(progress, catalog);
  const rec = useMemo(() => (runs ? dailyRecommendation(progress, runs, now, prefs.timeZone, catalog) : null), [runs, progress, now, prefs.timeZone, catalog]);
  const obs = useMemo(() => observeConcepts(runs ?? [], catalog), [runs, catalog]);
  const observed = obs.filter((o) => o.lastResult);
  const practisedThisWeek = week.filter((d) => progress.practiceDays.includes(d)).length;
  const lastRun = runs?.[0];
  const lastMission = lastRun ? content.entry(lastRun.missionId) : undefined;

  if (!ready) return <div className="p-8 text-sm text-muted">Loading…</div>;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-5 py-8">
      {gated && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-accent/40 bg-accent-soft p-4 text-sm">
          <span className="min-w-0 flex-1">
            {account?.expired
              ? `Your session has ended. Sign in again as ${account.name} to run scenarios and sync your work.`
              : "Browse the track and read any mission. Sign in with GitHub to run your code and keep your progress. It's free."}
          </span>
          <Button size="sm" variant="primary" onClick={() => openSignIn(account?.expired ? "expired" : "progress")}>
            {account?.expired ? "Sign in again" : "Sign in with GitHub"}
          </Button>
        </div>
      )}
      {params.get("stopped") && (
        <div role="status" className="rounded-lg border border-ok/40 bg-ok-soft p-4 text-sm text-ok">
          Good place to stop. Your code and notes are saved; the next situation will be waiting.
        </div>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <p className="text-xs text-muted">{track?.title}</p>
          <h1 className="text-2xl font-semibold tracking-tight">Your project</h1>
        </div>
        {prefs.showXp && (
          <div className="ml-auto text-right text-xs text-muted">
            <div className="text-lg font-semibold text-ink">{progress.xp} XP</div>
            <details>
              <summary className="cursor-pointer">How XP works</summary>
              <ul className="mt-1 text-left">
                {XP_RULES.map((r) => (
                  <li key={r.id}>
                    {r.label}: +{r.xp}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel className="p-5 lg:col-span-2">
          {current ? (
            <>
              <div className="text-xs text-muted">{progress.chapters[current.number!] ? "Continue" : "Start"} · chapter {current.number} of {chapters.length}</div>
              <h2 className="mt-1 text-lg font-semibold">{current.title}</h2>
              <p className="mt-1 text-sm text-muted">{current.summary}</p>
              <Link to={`/m/${current.id}`} className="mt-4 inline-flex h-9 items-center rounded-md bg-accent px-4 text-sm font-semibold text-accent-ink">
                {progress.chapters[current.number!] ? "Resume chapter" : "Open chapter"}
              </Link>
              {lastRun && lastMission && (
                <p className="mt-3 text-xs text-muted">
                  Last run: {lastMission.title}, {lastRun.verdict === "error" ? lastRun.runStatus.replace("_", " ") : `${lastRun.passed}/${lastRun.total} checks`} on {new Date(lastRun.createdAt).toLocaleString()}.
                </p>
              )}
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold">Track complete</h2>
              <p className="mt-1 text-sm text-muted">Every chapter passes. Daily drills keep the concepts sharp in new situations.</p>
            </>
          )}
        </Panel>

        <Panel className="p-5">
          <div className="text-xs text-muted">Today's drill · {today}</div>
          {rec ? (
            <>
              <h2 className="mt-1 font-semibold">{rec.drill.title}</h2>
              <p className="mt-1 text-xs text-muted">
                About {rec.drill.minutes} minutes · {rec.drill.concepts.map(content.conceptTitle).join(", ")}
              </p>
              <p className="mt-2 text-xs">
                <span className="font-medium">Why this one: </span>
                {rec.reason}
              </p>
              <Link to={`/m/${rec.drill.id}?seed=${rec.seed}`} className="mt-3 inline-flex h-8 items-center rounded-md border border-line px-3 text-sm hover:bg-panel-2">
                Open today's drill
              </Link>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted">Drills unlock when you complete chapter 1. Until then, the chapter is today's practice.</p>
          )}
        </Panel>
      </div>

      <Panel className="p-5">
        <h2 className="text-sm font-semibold">The track</h2>
        <ol className="mt-3 grid gap-2 md:grid-cols-3 lg:grid-cols-6">
          {chapters.map((c) => {
            const st = progress.chapters[c.number!]?.status;
            const open = isChapterUnlocked(progress, c.number!);
            return (
              <li key={c.id}>
                <Link
                  to={`/m/${c.id}`}
                  className={cx("block h-full rounded-md border p-3 text-xs", st === "completed" ? "border-ok/40 bg-ok-soft" : open ? "border-line hover:bg-panel-2" : "border-dashed border-line opacity-70")}
                >
                  <div className="flex items-center gap-1.5 text-muted">
                    <StatusIcon status={st === "completed" ? "passed" : "idle"} />
                    Chapter {c.number}
                    {!open && <span className="ml-auto">locked</span>}
                  </div>
                  <div className="mt-1 font-medium text-ink">{c.title}</div>
                  {progress.chapters[c.number!]?.anticipated && <div className="mt-1 text-accent">Handled before it was explained</div>}
                </Link>
              </li>
            );
          })}
        </ol>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel className="p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold">Observed in your runs</h2>
          <p className="mt-0.5 text-xs text-muted">Concepts the executable checks have seen you demonstrate. A handful of scenarios is evidence, not a measure of overall skill.</p>
          {observed.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Nothing yet. Run a scenario to start building evidence.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {observed.map((o) => (
                <li key={o.concept} className="flex flex-wrap items-baseline gap-2 py-2 text-sm">
                  <span className="w-56 font-medium">{o.title}</span>
                  <span className="text-xs text-muted">
                    {o.passedIn.length ? `Passed in: ${o.passedIn.map((p) => p.title).join(", ")}` : "Not yet passed"}
                  </span>
                  <Badge tone={o.lastResult!.passed ? "ok" : "bad"} className="ml-auto">
                    latest {o.lastResult!.passed ? "passed" : "failed"}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel className="p-5">
          <h2 className="text-sm font-semibold">This week</h2>
          <div className="mt-3 flex gap-1.5" aria-label={`Practised on ${practisedThisWeek} of 7 days this week`}>
            {week.map((d) => (
              <div key={d} className="flex flex-col items-center gap-1">
                <div className={cx("h-6 w-6 rounded", progress.practiceDays.includes(d) ? "bg-accent" : "border border-line", d === today && "ring-2 ring-accent/40")} />
                <span className="text-[10px] text-muted">{new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "narrow", timeZone: "UTC" })}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">
            {practisedThisWeek} of your goal of {prefs.weeklyGoal} practice days. Missed days do not reset anything.
          </p>
          <h3 className="mt-4 text-xs font-semibold">Milestones</h3>
          <ul className="mt-1 space-y-0.5 text-xs">
            {Object.entries(MILESTONES).map(([id, label]) => (
              <li key={id} className={progress.milestones[id] ? "text-ink" : "text-muted"}>
                {progress.milestones[id] ? "✓" : "○"} {label}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
