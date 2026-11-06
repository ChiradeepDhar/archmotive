import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LEVEL_LABEL, type CatalogEntry } from "@/content";
import { useApp } from "@/app/AppContext";
import { FREE_FOR_NOW, useOpenAccess } from "@/app/openAccess";
import { usePremium } from "@/app/premium";
import { forfeited } from "@/app/xp";
import { useContent } from "@/app/ContentContext";
import { isChapterUnlocked, isDrillUnlocked } from "@/app/progress";
import { Badge, Button, StatusIcon, cx } from "@/ui/kit";
import { CatalogGate } from "@/ui/ContentState";
import { PageHeader, StatCard } from "@/ui/PageHeader";

const PAGE = 50;
const DIFFICULTY = ["", "Warm-up", "Standard", "Tricky"];
const DIFFICULTY_TONE = [undefined, "ok", "warn", "bad"] as const;

export function Practice() {
  return (
    <CatalogGate>
      <PracticeInner />
    </CatalogGate>
  );
}

/**
 * The exercise list: search, filters, sorting and pages over the catalog cached on this device,
 * so it is instant and works offline. Filters live in the URL, so a filtered list can be shared.
 */
function PracticeInner() {
  const { progress, account } = useApp();
  const { premium: hasPremium } = usePremium(account && !account.expired ? account.id : null);
  // Open access (migration 0021): Premium stays labelled, but nothing is locked.
  const openAccess = useOpenAccess();
  const { catalog, conceptTitle, entry } = useContent();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const kind = (params.get("kind") ?? "drill") as "drill" | "chapter" | "lab" | "all";
  const access = (params.get("access") ?? "all") as "all" | "free" | "premium";
  const concept = params.get("concept") ?? "all";
  const difficulty = Number(params.get("difficulty") ?? 0);
  const status = (params.get("status") ?? "all") as "all" | "open" | "completed" | "locked";
  const sort = (params.get("sort") ?? "order") as "order" | "difficulty" | "short";
  const page = Math.max(0, Number(params.get("page") ?? 0) || 0);

  const set = (key: string, value: string | number, keepPage = false) => {
    const next = new URLSearchParams(params);
    if (value === "" || value === "all" || value === 0 || (key === "kind" && value === "drill") || (key === "sort" && value === "order")) next.delete(key);
    else next.set(key, String(value));
    if (!keepPage) next.delete("page");
    setParams(next, { replace: true });
  };

  const done = (e: CatalogEntry) =>
    e.kind === "chapter" ? progress.chapters[e.number!]?.status === "completed" : e.kind === "lab" ? progress.labs?.[e.slug]?.status === "completed" : progress.drills[e.slug]?.status === "completed";
  // Labs stand alone: open to everyone from the start.
  const open = (e: CatalogEntry) => (e.kind === "chapter" ? isChapterUnlocked(progress, e.number!) : e.kind === "lab" || isDrillUnlocked(progress, e));
  /** Premium, and this learner does not have it: listed with its summary, opened with an unlock panel. */
  const gated = (e: CatalogEntry) => e.premium && !hasPremium && !openAccess;
  const href = (e: CatalogEntry) => (e.kind === "lab" ? `/lab/${e.slug}` : `/m/${e.id}`);
  // Katas are retired; until the content repo unpublishes them they are simply not listed.
  const practice = useMemo(() => (catalog?.exercises ?? []).filter((e) => e.kind !== "kata"), [catalog]);
  const premiumCount = practice.filter((e) => e.premium).length;
  const freeCount = practice.length - premiumCount;

  const rows = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const text = (e: CatalogEntry) => `${e.title} ${e.summary} ${e.concepts.map(conceptTitle).join(" ")}`.toLowerCase();
    const list = practice
      .filter((e) => kind === "all" || e.kind === kind)
      .filter((e) => access === "all" || e.premium === (access === "premium"))
      .filter((e) => concept === "all" || e.concepts.includes(concept))
      .filter((e) => !difficulty || e.difficulty === difficulty)
      .filter((e) => (status === "all" ? true : status === "completed" ? done(e) : status === "locked" ? !open(e) : open(e) && !done(e)))
      .filter((e) => words.every((w) => text(e).includes(w)));
    const by: Record<typeof sort, (a: CatalogEntry, b: CatalogEntry) => number> = {
      order: (a, b) => a.position - b.position,
      difficulty: (a, b) => (a.difficulty ?? 0) - (b.difficulty ?? 0) || a.position - b.position,
      short: (a, b) => a.minutes - b.minutes || a.position - b.position,
    };
    return list.sort(by[sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practice, q, kind, access, concept, difficulty, status, sort, progress]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = rows.slice(current * PAGE, current * PAGE + PAGE);
  const solved = rows.filter(done).length;
  const select = "am-field";
  const available = rows.filter((e) => open(e) && !gated(e) && !done(e)).length;
  const matchingConcepts = new Set(rows.flatMap((e) => e.concepts)).size;

  return (
    <div className="am-app-page am-practice-page">
      <PageHeader eyebrow="THE PRACTICE LIBRARY" title={<>Build better <em>instincts.</em></>} description="Guided chapters, short drills and full repository labs, all with working code. Each drill opens after the chapter that introduces its concept; labs are open from the start." />
      <div className="am-stat-grid">
        <StatCard label="Matching incidents" value={rows.length} detail="Chapters, drills and labs in your selection" />
        <StatCard label="Ready to practise" value={available} detail="Unlocked and waiting for your next fix" tone="apricot" />
        <StatCard label="Completed" value={solved} detail="In your current selection" tone="ice" />
        <StatCard label="Concepts to explore" value={matchingConcepts} detail="Engineering ideas behind the incidents" />
      </div>

      {!hasPremium && premiumCount > 0 && openAccess && (
        <section className="am-unlock-band" aria-labelledby="unlock-band-title">
          <div>
            <span className="am-section-kicker">
              ALL {practice.length} OPEN · PREMIUM FREE FOR NOW
            </span>
            <h2 id="unlock-band-title">Everything is open. Practise all of it.</h2>
            <p>For a limited time, every chapter, drill and repository lab is free with an account, Premium included. Premium problems stay marked, so you know what passes will include.</p>
          </div>
          <Link to="/practice?access=premium" className="am-unlock-cta">
            Try a Premium problem
          </Link>
        </section>
      )}
      {!hasPremium && premiumCount > 0 && !openAccess && (
        <section className="am-unlock-band" aria-labelledby="unlock-band-title">
          <div>
            <span className="am-section-kicker">
              {freeCount} FREE · {premiumCount} MORE WITH PREMIUM
            </span>
            <h2 id="unlock-band-title">Start free. Go further when you are ready.</h2>
            <p>The free problems are yours to keep with a free account. Premium opens every chapter, drill and repository lab, with new incidents every month.</p>
          </div>
          <Link to="/premium" className="am-unlock-cta">
            See Premium plans
          </Link>
        </section>
      )}

      <div className="am-filter-panel">
        <div className="am-section-heading-row"><div><span className="am-section-kicker">FIND YOUR NEXT CHALLENGE</span><h2>Make practice your own</h2></div><Button size="sm" variant="ghost" disabled={params.size === 0} onClick={() => setParams(new URLSearchParams(), { replace: true })}>Reset filters ↺</Button></div>
        <div className="am-filter-fields">
        <label className="am-filter-search">
          Search
          <input type="search" className={cx(select, "w-full")} placeholder="Title, situation or concept" value={q} onChange={(e) => set("q", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          Type
          <select className={select} value={kind} onChange={(e) => set("kind", e.target.value)}>
            <option value="drill">Drills</option>
            <option value="chapter">Chapters</option>
            <option value="lab">Repository labs</option>
            <option value="all">Everything</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Access
          <select className={select} value={access} onChange={(e) => set("access", e.target.value)}>
            <option value="all">Free and Premium</option>
            <option value="free">Free</option>
            <option value="premium">Premium</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Concept
          <select className={select} value={concept} onChange={(e) => set("concept", e.target.value)}>
            <option value="all">All concepts</option>
            {catalog?.concepts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Difficulty
          <select className={select} value={difficulty} onChange={(e) => set("difficulty", Number(e.target.value))}>
            <option value={0}>Any</option>
            {[1, 2, 3].map((d) => (
              <option key={d} value={d}>
                {DIFFICULTY[d]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Status
          <select className={select} value={status} onChange={(e) => set("status", e.target.value)}>
            <option value="all">All</option>
            <option value="open">To do</option>
            <option value="completed">Completed</option>
            <option value="locked">Opens after a chapter</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Sort
          <select className={select} value={sort} onChange={(e) => set("sort", e.target.value)}>
            <option value="order">Suggested order</option>
            <option value="difficulty">Easiest first</option>
            <option value="short">Shortest first</option>
          </select>
        </label>
        </div>
      </div>

      <div className="am-library-panel">
        <div className="am-library-heading"><h2>Incident collection</h2><span aria-live="polite">{solved} of {rows.length} completed</span></div>
        <div className="am-library-scroll">
        <table className="am-library-table w-full min-w-[640px] text-left text-sm">
          <caption className="sr-only">Exercises matching the filters, page {current + 1} of {pages}</caption>
          <thead className="border-b border-line text-xs text-muted">
            <tr>
              <th scope="col" className="w-16 px-3 py-2 font-medium">Status</th>
              <th scope="col" className="px-3 py-2 font-medium">Title</th>
              <th scope="col" className="px-3 py-2 font-medium">Concepts</th>
              <th scope="col" className="w-24 px-3 py-2 font-medium">Difficulty</th>
              <th scope="col" className="w-20 px-3 py-2 text-right font-medium">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((e) => {
              const unlocked = open(e);
              const locked = gated(e);
              const completed = done(e);
              const needs = e.prerequisite ? entry(`ch${e.prerequisite}`) : undefined;
              return (
                // The padlock means Premium only. A free problem that waits for its chapter says so in words.
                <tr key={e.id} className={cx("align-top", locked ? "am-library-premium" : !unlocked && "am-library-locked text-muted", completed && "am-library-completed")}>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex items-center gap-1.5 text-xs">
                      <StatusIcon status={completed ? "passed" : "idle"} />
                      <span className="sr-only">{completed ? "Completed" : locked ? "Premium" : unlocked ? "To do" : "Opens after an earlier chapter"}</span>
                      {locked && <span aria-hidden="true">🔒</span>}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <Link to={href(e)} className={cx("font-medium hover:underline", unlocked || locked ? "text-ink" : "text-muted")}>
                      {e.kind === "chapter" ? `Chapter ${e.number}: ${e.title}` : e.title}
                    </Link>
                    {e.kind === "lab" && <Badge className="ml-2">Repository lab</Badge>}
                    {e.premium ? <Badge tone="accent" className="ml-2">{openAccess && !hasPremium ? FREE_FOR_NOW : "Premium"}</Badge> : !hasPremium && <Badge tone="ok" className="ml-2">Free</Badge>}
                    {forfeited(progress, e.id) && <Badge className="ml-2">Solution viewed</Badge>}
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted">{unlocked || locked ? e.summary : `Opens after Chapter ${e.prerequisite}${needs ? `: ${needs.title}` : ""}.`}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {e.concepts.map((c) => (
                        <button key={c} type="button" onClick={() => set("concept", c)} className="rounded focus-visible:ring-2" title={`Show only ${conceptTitle(c)}`}>
                          <Badge tone="accent">{conceptTitle(c)}</Badge>
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">{e.level ? <Badge tone="accent">{LEVEL_LABEL[e.level]}</Badge> : e.difficulty ? <Badge tone={DIFFICULTY_TONE[e.difficulty]}>{DIFFICULTY[e.difficulty]}</Badge> : <span className="text-xs text-muted">Guided</span>}</td>
                  <td className="px-3 py-2.5 text-right text-xs text-muted">{e.minutes} min</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        {shown.length === 0 && <div className="am-library-empty"><span aria-hidden="true">⌕</span><h3>A different challenge is waiting.</h3><p>Try another concept or clear your filters to explore the full library.</p><Button onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button></div>}
      </div>

      {pages > 1 && (
        <nav className="am-library-pagination" aria-label="Pages">
          <span>
            {current * PAGE + 1}–{Math.min(rows.length, (current + 1) * PAGE)} of {rows.length}
          </span>
          <span className="flex gap-2">
            <Button size="sm" disabled={current === 0} onClick={() => set("page", current - 1, true)}>
              Previous
            </Button>
            <Button size="sm" disabled={current >= pages - 1} onClick={() => set("page", current + 1, true)}>
              Next
            </Button>
          </span>
        </nav>
      )}
    </div>
  );
}
