import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { CatalogEntry } from "@/content";
import { useApp } from "@/app/AppContext";
import { useContent } from "@/app/ContentContext";
import { isChapterUnlocked, isDrillUnlocked } from "@/app/progress";
import { Badge, Button, StatusIcon, cx } from "@/ui/kit";
import { CatalogGate } from "@/ui/ContentState";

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
  const { progress } = useApp();
  const { catalog, conceptTitle, entry } = useContent();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const kind = (params.get("kind") ?? "drill") as "drill" | "chapter" | "all";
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

  const done = (e: CatalogEntry) => (e.kind === "chapter" ? progress.chapters[e.number!]?.status === "completed" : progress.drills[e.slug]?.status === "completed");
  const open = (e: CatalogEntry) => (e.kind === "chapter" ? isChapterUnlocked(progress, e.number!) : isDrillUnlocked(progress, e));

  const rows = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const text = (e: CatalogEntry) => `${e.title} ${e.summary} ${e.concepts.map(conceptTitle).join(" ")}`.toLowerCase();
    const list = (catalog?.exercises ?? [])
      .filter((e) => kind === "all" || e.kind === kind)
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
  }, [catalog, q, kind, concept, difficulty, status, sort, progress]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = rows.slice(current * PAGE, current * PAGE + PAGE);
  const solved = rows.filter(done).length;
  const select = "h-8 rounded-md border border-line bg-panel px-2 text-sm";

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">Practice library</h1>
          <p className="mt-1 text-sm text-muted">Short incidents with real code. Each drill unlocks after the chapter that teaches its concept.</p>
        </div>
        <p className="text-xs text-muted" aria-live="polite">
          {solved} of {rows.length} completed
        </p>
      </div>

      <div className="mt-5 flex flex-wrap items-end gap-3 text-xs">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1">
          Search
          <input type="search" className={cx(select, "w-full")} placeholder="Title, situation or concept" value={q} onChange={(e) => set("q", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          Type
          <select className={select} value={kind} onChange={(e) => set("kind", e.target.value)}>
            <option value="drill">Drills</option>
            <option value="chapter">Chapters</option>
            <option value="all">Everything</option>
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
            <option value="locked">Not unlocked yet</option>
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

      <div className="mt-5 overflow-x-auto rounded-lg border border-line bg-panel">
        <table className="w-full min-w-[640px] text-left text-sm">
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
              const completed = done(e);
              const needs = e.prerequisite ? entry(`ch${e.prerequisite}`) : undefined;
              return (
                <tr key={e.id} className={cx("align-top", !unlocked && "text-muted")}>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex items-center gap-1.5 text-xs">
                      <StatusIcon status={completed ? "passed" : "idle"} />
                      <span className="sr-only">{completed ? "Completed" : unlocked ? "To do" : "Locked"}</span>
                      {!unlocked && <span aria-hidden="true">🔒</span>}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <Link to={`/m/${e.id}`} className={cx("font-medium hover:underline", unlocked ? "text-ink" : "text-muted")}>
                      {e.kind === "chapter" ? `Chapter ${e.number}: ${e.title}` : e.title}
                    </Link>
                    {e.premium && <Badge tone="accent" className="ml-2">Premium</Badge>}
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted">{unlocked ? e.summary : `Unlocks after chapter ${e.prerequisite}${needs ? `, ${needs.title}` : ""}.`}</p>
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
                  <td className="px-3 py-2.5">{e.difficulty ? <Badge tone={DIFFICULTY_TONE[e.difficulty]}>{DIFFICULTY[e.difficulty]}</Badge> : <span className="text-xs text-muted">Guided</span>}</td>
                  <td className="px-3 py-2.5 text-right text-xs text-muted">{e.minutes} min</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && <p className="p-6 text-center text-sm text-muted">Nothing matches these filters.</p>}
      </div>

      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-xs text-muted" aria-label="Pages">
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
