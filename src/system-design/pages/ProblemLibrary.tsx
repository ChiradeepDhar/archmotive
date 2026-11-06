import { Link, useSearchParams } from "react-router-dom";
import { useAcademyContent } from "../ContentProvider";
import { useAcademy } from "../state";
import { problemMatches, problemProgressId } from "../pilot-model";
import { lessonPath } from "../catalog";
import type { DesignProblem } from "../types";
import { CourseFaq, CourseIntro } from "../components/CourseIntro";
import { PremiumBadge } from "../components/PremiumBadge";
export function ProblemCard({
  problem: p,
  list = false,
}: {
  problem: DesignProblem;
  list?: boolean;
}) {
  const { get, save, ready } = useAcademy();
  const { catalog } = useAcademyContent();
  const id = problemProgressId(p),
    saved = get(id, "bookmark", false),
    lesson = catalog!.lessons.find((l) => l.slug === p.lessonSlug);
  return (
    <article className={`sd-problem-card ${list ? "is-list" : ""}`}>
      <div className="sd-card-top">
        <span className="sd-pill">
          {p.type} ·{" "}
          {[
            ...new Set(p.variants.map((v) => v.level.replace("SDE", "SDE-"))),
          ].join(" / ")}
        </span>
        <button
          className="sd-bookmark-icon"
          disabled={!ready}
          aria-label={`${saved ? "Remove bookmark for" : "Bookmark"} ${p.title}`}
          aria-pressed={saved}
          onClick={() => void save(id, { bookmark: !saved })}
        >
          {saved ? "◆" : "◇"}
        </button>
      </div>
      <div>
        <small
          className={`sd-availability ${p.status === "planned" ? "is-planned" : ""}`}
        >
          {p.status === "reference"
            ? "Reference experience"
            : p.status === "lesson"
              ? "Lesson available"
              : "Coming soon"}
        </small>
        {lesson?.access === "premium" && <PremiumBadge />}
        <h3>
          <Link to={`/system-design/problems/${p.id}`}>{p.title}</Link>
        </h3>
        <p>{p.summary}</p>
      </div>
      <div className="sd-tags">
        {p.concepts.slice(0, 4).map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <div className="sd-card-bottom">
        <span>
          {p.domain} · {p.difficulty}
        </span>
        <span>
          {p.minutes} min
        </span>
      </div>
      <div className="sd-problem-actions">
        <Link className="sd-text-link" to={`/system-design/problems/${p.id}`}>
          View scope & variants →
        </Link>
        {lesson && (
          <Link className="sd-text-link" to={lessonPath(lesson)}>
            Learn the solution ↗
          </Link>
        )}
      </div>
      <small>
        {get(id, "completedAt", 0)
          ? "✓ Completed"
          : get(id, "visitedAt", 0)
            ? "In progress"
            : "Not started"}{" "}
        · {p.prerequisites.length} recommended foundations
      </small>
    </article>
  );
}
export default function ProblemLibrary({ area }: { area: string }) {
  const { catalog } = useAcademyContent();
  const { get } = useAcademy();
  const [params, setParams] = useSearchParams();
  const problems = catalog!.problems ?? [];
  const filters = Object.fromEntries(
    [
      "q",
      "level",
      "type",
      "difficulty",
      "domain",
      "collection",
      "availability",
    ].map((k) => [k, params.get(k) ?? ""]),
  );
  filters.type = params.get("type") ?? (area === "lld" ? "LLD" : "HLD");
  const status = params.get("status") ?? "",
    view = params.get("view") ?? "cards";
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (key === "type" || value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    setParams(next, { replace: true });
  };
  const filtered = problems
    .filter((p) => problemMatches(p, filters))
    .filter((p) => {
      const id = problemProgressId(p);
      return (
        !status ||
        (status === "saved"
          ? get(id, "bookmark", false)
          : status === "complete"
            ? !!get(id, "completedAt", 0)
            : status === "progress"
              ? !!get(id, "visitedAt", 0) && !get(id, "completedAt", 0)
              : !get(id, "visitedAt", 0))
      );
    });
  const pages = Math.max(1, Math.ceil(filtered.length / 18)),
    page = Math.min(
      pages,
      Math.max(1, Math.floor(Number(params.get("page"))) || 1),
    );
  return (
    <div className="sd-library">
      <CourseIntro catalog={catalog!} track={area === "lld" ? "LLD" : "HLD"} />
      <header className="sd-library-heading" id="problem-library">
        <span className="sd-section-label">THE PROBLEM LIBRARY</span>
        <h2>
          {area === "lld" ? "Model the objects." : "Reason about systems."} <em>Defend every decision.</em>
        </h2>
        <p>
          {problems.length} problems, from foundational models to distributed systems.{" "}
          {problems.filter((p) => p.status === "reference").length} have a complete walkthrough today; the rest say
          Coming soon. Bookmark them and they will be waiting.
        </p>
      </header>
      <details className="sd-library-collections">
        <summary>
          Browse collections{" "}
          {filters.collection
            ? `· ${catalog!.collections?.find((c) => c.id === filters.collection)?.title ?? ""}`
            : `· ${catalog!.collections?.length ?? 0} learning paths`}
        </summary>
        <div className="sd-collection-strip" aria-label="Problem collections">
          {catalog!.collections?.map((c) => (
            <button
              key={c.id}
              aria-pressed={filters.collection === c.id}
              onClick={() =>
                update("collection", filters.collection === c.id ? "" : c.id)
              }
            >
              {c.title}
            </button>
          ))}
        </div>
      </details>
      {filters.collection && (
        <p className="sd-help">
          {
            catalog!.collections?.find((c) => c.id === filters.collection)
              ?.description
          }
        </p>
      )}
      <form
        className="sd-library-filters"
        role="search"
        onSubmit={(e) => e.preventDefault()}
      >
        <label className="sd-search">
          Search problems
          <input
            type="search"
            value={filters.q}
            onChange={(e) => update("q", e.target.value)}
            placeholder="Try BookMyShow, idempotency, Kafka…"
          />
        </label>
        {(
          [
            ["level", "Interview level", ["SDE1", "SDE2", "SDE3"]],
            ["type", "Design type", ["HLD", "LLD", "Hybrid"]],
            [
              "difficulty",
              "Difficulty",
              ["Beginner", "Intermediate", "Advanced"],
            ],
            [
              "domain",
              "Domain",
              [...new Set(problems.map((p) => p.domain))].sort(),
            ],
            [
              "availability",
              "Availability",
              ["reference", "lesson", "planned"],
            ],
            [
              "status",
              "Your progress",
              ["saved", "progress", "complete", "new"],
            ],
          ] as [string, string, string[]][]
        ).map(([key, label, options]) => (
          <label key={key}>
            {label}
            <select
              value={key === "status" ? status : filters[key]}
              onChange={(e) => update(key, e.target.value)}
            >
              <option value="">All</option>
              {options.map((v) => (
                <option key={v} value={v}>
                  {(
                    {
                      reference: "Reference available",
                      planned: "Coming soon",
                      saved: "Bookmarked",
                      progress: "In progress",
                      complete: "Completed",
                      new: "Not started",
                    } as Record<string, string>
                  )[v] ?? v.replace("SDE", "SDE-")}
                </option>
              ))}
            </select>
          </label>
        ))}
      </form>
      <div className="sd-library-results">
        <p role="status">
          {filtered.length} problems ·{" "}
          {filtered.filter((p) => p.status === "reference").length} reference
          experiences in this view
        </p>
        <div className="sd-segmented" role="group" aria-label="Catalog view">
          <button
            aria-pressed={view === "cards"}
            onClick={() => update("view", "cards")}
          >
            Cards
          </button>
          <button
            aria-pressed={view === "list"}
            onClick={() => update("view", "list")}
          >
            List
          </button>
        </div>
        <button
          className="sd-text-link"
          onClick={() => setParams({ area, type: "" })}
        >
          Clear filters
        </button>
      </div>
      <div className={view === "list" ? "sd-problem-list" : "sd-problem-grid"}>
        {filtered.slice((page - 1) * 18, page * 18).map((p) => (
          <ProblemCard key={p.id} problem={p} list={view === "list"} />
        ))}
      </div>
      {!filtered.length && (
        <div className="sd-empty">
          <h2>No matching problems.</h2>
          <p>Try another level, domain or availability filter.</p>
        </div>
      )}
      {pages > 1 && (
        <nav className="sd-stage-controls" aria-label="Problem pages">
          <button
            disabled={page === 1}
            onClick={() => {
              const next = new URLSearchParams(params);
              next.set("page", String(page - 1));
              setParams(next);
            }}
          >
            ← Previous page
          </button>
          <span>
            {page} / {pages}
          </span>
          <button
            disabled={page === pages}
            onClick={() => {
              const next = new URLSearchParams(params);
              next.set("page", String(page + 1));
              setParams(next);
            }}
          >
            Next page →
          </button>
        </nav>
      )}
      <CourseFaq track={area === "lld" ? "LLD" : "HLD"} />
    </div>
  );
}
