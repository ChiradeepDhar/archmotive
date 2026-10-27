import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { Catalog } from "@/content";
import { useApp } from "@/app/AppContext";
import { providerNames } from "@/app/auth";
import { useContent } from "@/app/ContentContext";
import { CatalogGate } from "@/ui/ContentState";
import { MILESTONES, XP_RULES, currentChapter, dailyRecommendation, dateKey, isChapterUnlocked, observeConcepts, weekKeys } from "@/app/progress";
import { db, type RunRec } from "@/app/store";
import { Badge, Button, Panel, StatusIcon, cx } from "@/ui/kit";
import { PageHeader, StatCard } from "@/ui/PageHeader";

export function Dashboard() {
  return (
    <CatalogGate>
      <DashboardInner />
    </CatalogGate>
  );
}

function DashboardInner() {
  const { owner, progress, prefs, ready, gated, account, openSignIn, providers } = useApp();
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
  const completedChapters = chapters.filter((c) => progress.chapters[c.number!]?.status === "completed").length;
  const drills = catalog.exercises.filter((entry) => entry.kind === "drill");
  const completedDrills = drills.filter((entry) => progress.drills[entry.slug]?.status === "completed").length;
  const evidencedConcepts = observed.filter((o) => o.passedIn.length > 0).length;
  const milestoneCount = Object.keys(MILESTONES).filter((id) => progress.milestones[id]).length;

  if (!ready) return <div className="p-8 text-sm text-muted">Loading…</div>;

  return (
    <div className="am-app-page am-dashboard-page">
      {gated && (
        <div className="am-account-notice flex flex-wrap items-center gap-3 rounded-lg border border-accent/40 bg-accent-soft p-4 text-sm">
          <span className="min-w-0 flex-1">
            {account?.expired
              ? `Your session has ended. Sign in again as ${account.name} to run scenarios and sync your work.`
              : `Browse the track and read any mission. Sign in with ${providerNames(providers)} to run your code and keep your progress. It's free.`}
          </span>
          <Button size="sm" variant="primary" onClick={() => openSignIn(account?.expired ? "expired" : "progress")}>
            {account?.expired ? "Sign in again" : "Sign in"}
          </Button>
        </div>
      )}
      {params.get("stopped") && (
        <div role="status" className="rounded-lg border border-ok/40 bg-ok-soft p-4 text-sm text-ok">
          Good place to stop. Your code and notes are saved; the next situation will be waiting.
        </div>
      )}
      <PageHeader eyebrow="YOUR PRACTICE GROUND" title={<>Your engineering <em>practice.</em></>} description="Continue your service, follow the evidence, and see how your decisions are developing." aside={prefs.showXp ? (
          <div className="am-xp-summary">
            <span>EXPERIENCE EARNED</span>
            <strong>{progress.xp.toLocaleString()} <small>XP</small></strong>
            <details>
              <summary className="cursor-pointer">How XP works</summary>
              <ul>
                {XP_RULES.map((r) => (
                  <li key={r.id}>
                    {r.label}: +{r.xp}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        ) : undefined} />

      <div className="am-stat-grid">
        <StatCard label="Chapters completed" value={<>{completedChapters}<small> / {chapters.length}</small></>} detail="One service, connected decisions" />
        <StatCard label="Drills completed" value={<>{completedDrills}<small> / {drills.length}</small></>} detail="Practice in new situations" tone="apricot" />
        <StatCard label="Practice days this week" value={<>{practisedThisWeek}<small> / {prefs.weeklyGoal}</small></>} detail="Your weekly goal, at your pace" tone="ice" />
        <StatCard label="Concepts with evidence" value={evidencedConcepts} detail="Passed in your recorded scenarios" />
      </div>

      <div className="am-dashboard-next">
        <Panel className="am-resume-panel">
          {current ? (
            <>
              <div className="am-section-kicker">{track?.title}</div>
              <div className="am-resume-chapter"><span>CHAPTER {String(current.number).padStart(2, "0")} / {String(chapters.length).padStart(2, "0")}</span><Badge tone="accent">{progress.chapters[current.number!] ? "In progress" : "Ready to begin"}</Badge></div>
              <h2>{current.title}</h2>
              <p className="am-resume-description">{current.summary}</p>
              <Link to={`/m/${current.id}`} className="am-action-link am-action-primary">
                {progress.chapters[current.number!] ? "Resume chapter" : "Open chapter"}<span aria-hidden="true">↗</span>
              </Link>
              {lastRun && lastMission && (
                <p className="am-last-run">
                  Last run · {lastMission.title} · {lastRun.verdict === "error" ? lastRun.runStatus.replace("_", " ") : `${lastRun.passed}/${lastRun.total} checks passed`}<span>{new Date(lastRun.createdAt).toLocaleString(undefined, { timeZone: prefs.timeZone })}</span>
                </p>
              )}
            </>
          ) : (
            <>
              <span className="am-section-kicker">A SERVICE THAT KEEPS GETTING BETTER</span>
              <h2>Track complete.</h2>
              <p className="mt-1 text-sm text-muted">Every chapter passes. Daily drills keep the concepts sharp in new situations.</p>
              <Link to="/practice" className="am-action-link am-action-primary">Explore daily drills <span aria-hidden="true">↗</span></Link>
            </>
          )}
        </Panel>

        <Panel className="am-daily-panel">
          <div className="am-section-kicker">A SMALL CHALLENGE, TODAY</div>
          <span className="am-daily-date">{new Date(`${today}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" })}</span>
          {rec ? (
            <>
              <h2>{rec.drill.title}</h2>
              <p className="mt-1 text-xs text-muted">
                About {rec.drill.minutes} minutes · {rec.drill.concepts.map(content.conceptTitle).join(", ")}
              </p>
              <p className="mt-2 text-xs">
                <span className="font-medium">Why this one: </span>
                {rec.reason}
              </p>
              <Link to={`/m/${rec.drill.id}?seed=${rec.seed}`} className="am-action-link am-action-secondary">
                Open today's drill <span aria-hidden="true">→</span>
              </Link>
            </>
          ) : (
            <><h2>Build your foundation.</h2><p className="mt-2 text-sm text-muted">Drills unlock when you complete chapter 1. Until then, your service is today's practice.</p><Link to="/m/ch1" className="am-action-link am-action-secondary">Explore chapter 1 <span aria-hidden="true">→</span></Link></>
          )}
        </Panel>
      </div>

      <Panel className="am-track-panel">
        <div className="am-section-heading-row"><div><span className="am-section-kicker">THE SERVICE EVOLVES WITH YOU</span><h2>Your chapter path</h2></div><span>{completedChapters} of {chapters.length} completed</span></div>
        <ol className="am-track-grid">
          {chapters.map((c) => {
            const st = progress.chapters[c.number!]?.status;
            const open = isChapterUnlocked(progress, c.number!);
            return (
              <li key={c.id}>
                <Link
                  to={`/m/${c.id}`}
                  className={cx("am-track-step", st === "completed" ? "is-complete" : open ? "is-open" : "is-locked")}
                >
                  <div className="am-track-step-top"><strong>{String(c.number).padStart(2, "0")}</strong><StatusIcon status={st === "completed" ? "passed" : "idle"} /></div>
                  <h3>{c.title}</h3>
                  <span className="am-track-step-state">{st === "completed" ? "Completed" : st ? "Continue practising" : open ? "Ready to explore" : `After chapter ${c.number! - 1}`}</span>
                  {progress.chapters[c.number!]?.anticipated && <div className="mt-1 text-accent">Handled before it was explained</div>}
                </Link>
              </li>
            );
          })}
        </ol>
      </Panel>

      <div className="am-dashboard-evidence">
        <Panel className="am-evidence-panel">
          <span className="am-section-kicker">LET THE RESULTS TELL THE STORY</span>
          <h2>Evidence of your progress</h2>
          <p className="mt-0.5 text-xs text-muted">Concepts the executable checks have seen you demonstrate. A handful of scenarios is evidence, not a measure of overall skill.</p>
          {observed.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Nothing yet. Run a scenario to start building evidence.</p>
          ) : (
            <ul className="am-concept-evidence-list">
              {observed.map((o) => (
                <li key={o.concept}>
                  <span className="am-concept-name">{o.title}</span>
                  <span className="am-concept-proof">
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
        <Panel className="am-week-panel">
          <span className="am-section-kicker">KEEP YOUR MOMENTUM</span>
          <h2>Your week, at a glance</h2>
          <div className="am-week-calendar" aria-label={`Practised on ${practisedThisWeek} of 7 days this week`}>
            {week.map((d) => (
              <div key={d} className={cx("am-week-day", progress.practiceDays.includes(d) && "is-practised", d === today && "is-today")}>
                <div>{progress.practiceDays.includes(d) ? "✓" : ""}</div>
                <span className="text-[10px] text-muted">{new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "narrow", timeZone: "UTC" })}</span>
              </div>
            ))}
          </div>
          <progress className="am-goal-progress" max={prefs.weeklyGoal} value={Math.min(practisedThisWeek, prefs.weeklyGoal)} aria-label="Weekly practice goal" />
          <p className="mt-3 text-xs text-muted">
            {practisedThisWeek} of your goal of {prefs.weeklyGoal} practice days. Missed days do not reset anything.
          </p>
          <details className="am-milestones"><summary>Milestones <span>{milestoneCount} / {Object.keys(MILESTONES).length}</span></summary>
          <ul>
            {Object.entries(MILESTONES).map(([id, label]) => (
              <li key={id} className={progress.milestones[id] ? "text-ink" : "text-muted"}>
                {progress.milestones[id] ? "✓" : "○"} {label}
              </li>
            ))}
          </ul>
          </details>
        </Panel>
      </div>

      <Panel className="am-recent-runs">
        <div className="am-section-heading-row"><div><span className="am-section-kicker">EVERY ITERATION LEAVES EVIDENCE</span><h2>Recent runs</h2></div><Link to="/practice" className="am-inline-link">Find your next incident ↗</Link></div>
        {!runs?.length ? <div className="am-empty-inline"><span aria-hidden="true">↳</span><p>Your next run starts the story. Open a chapter and the results will appear here.</p></div> : <div className="am-run-list">{runs.slice(0, 4).map((run) => <div key={run.id} className="am-run-row"><div><strong>{content.entry(run.missionId)?.title ?? run.missionId}</strong><span>{new Date(run.createdAt).toLocaleString(undefined, { timeZone: prefs.timeZone })} · seed {run.seed}</span></div><Badge tone={run.verdict === "passed" ? "ok" : run.verdict === "error" ? "warn" : "bad"}>{run.verdict === "error" ? "Run error" : `${run.passed}/${run.total} checks passed`}</Badge><Link to={`/m/${run.missionId}`} aria-label={`Open ${content.entry(run.missionId)?.title ?? run.missionId}`}><span aria-hidden="true">↗</span></Link></div>)}</div>}
      </Panel>
    </div>
  );
}
