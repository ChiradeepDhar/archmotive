import { Link, useSearchParams } from "react-router-dom";
import { useAcademy } from "../state";
import { lessonPath, searchLessons } from "../catalog";
import { useAcademyContent } from "../ContentProvider";
import ArchitectureHero from "../components/ArchitectureHero";
import { PremiumBadge } from "../components/PremiumBadge";
import type { LessonSummary } from "../types";
import ProblemLibrary, { ProblemCard } from "./ProblemLibrary";

function LessonCard({ lesson }: { lesson: LessonSummary }) {
  const { get } = useAcademy();
  const done = !!get(`lesson-${lesson.slug}`, "completedAt", 0);
  const started = !!get(`lesson-${lesson.slug}`, "visitedAt", 0);
  const missing = lesson.prerequisites.filter(
    (slug) => !get(`lesson-${slug}`, "completedAt", 0),
  );
  return (
    <Link
      className={`sd-lesson-card ${lesson.track === "LLD" ? "sd-lld-card" : ""}`}
      to={lessonPath(lesson)}
    >
      <div className="sd-card-top">
        <span className="sd-pill">
          {lesson.track} · {lesson.type}
        </span>
        <span>
          {done
            ? "✓ Completed"
            : started
              ? "In progress"
              : `${lesson.minutes} min`}
        </span>
      </div>
      <span className="sd-card-symbol" aria-hidden="true">
        {lesson.slug === "scale-from-zero"
          ? "⑂"
          : lesson.track === "HLD"
            ? "⤴"
            : "{ }"}
      </span>
      <h3>
        {lesson.title}
        {lesson.access === "premium" && <PremiumBadge />}
      </h3>
      <p>{lesson.summary}</p>
      <div className="sd-tags">
        {lesson.tags.slice(0, 3).map((tag) => (
          <span key={tag}>{tag}</span>
        ))}
      </div>
      <div className="sd-card-bottom">
        <span>
          {lesson.level}
          {missing.length
            ? ` · ${missing.length} prerequisite${missing.length === 1 ? "" : "s"}`
            : " · Ready to learn"}
        </span>
        <span aria-hidden="true">↗</span>
      </div>
    </Link>
  );
}
export default function Hub() {
  const { catalog } = useAcademyContent();
  const { lessons, roadmap } = catalog!;
  const { get, ready } = useAcademy();
  const [params, setParams] = useSearchParams();
  const area = params.get("area") ?? "overview";
  const query = params.get("q") ?? "",
    level = params.get("level") ?? "All",
    saved = params.get("saved") === "1";
  const track =
    area === "hld"
      ? "HLD"
      : area === "lld"
        ? "LLD"
        : (params.get("track") ?? "All");
  const type =
    area === "learn"
      ? "Foundation"
      : area === "hld" || area === "lld"
        ? "Case study"
        : "All";
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    value && value !== "All" ? next.set(key, value) : next.delete(key);
    setParams(next, { replace: true });
  };
  const complete = lessons.filter((l) =>
    get(`lesson-${l.slug}`, "completedAt", 0),
  );
  const recent = lessons
    .filter((l) => get(`lesson-${l.slug}`, "visitedAt", 0))
    .sort(
      (a, b) =>
        get(`lesson-${b.slug}`, "visitedAt", 0) -
        get(`lesson-${a.slug}`, "visitedAt", 0),
    );
  const next =
    recent.find((l) => !get(`lesson-${l.slug}`, "completedAt", 0)) ??
    lessons.find(
      (l) =>
        !get(`lesson-${l.slug}`, "completedAt", 0) &&
        l.prerequisites.every((p) => get(`lesson-${p}`, "completedAt", 0)),
    ) ??
    lessons[0];
  const filtered = searchLessons(lessons, query, track, level, type).filter(
    (l) => !saved || get(`lesson-${l.slug}`, "bookmark", false),
  );
  const prerequisite = lessons.find(
    (lesson) =>
      next.prerequisites.includes(lesson.slug) &&
      !get(`lesson-${lesson.slug}`, "completedAt", 0),
  );
  if ((area === "hld" || area === "lld") && catalog?.problems)
    return <ProblemLibrary area={area} />;
  return (
    <div className="sd-hub">
      <header className="sd-hero">
        <div>
          <span className="sd-section-label">
            <span className="sd-live-dot" /> THINK IN SYSTEMS. BUILD WITH
            INTENT.
          </span>
          <h1>
            Master System Design,
            <br />
            <em>One Architecture</em>
            <br />
            at a Time.
          </h1>
          <p>
            Follow the request. Explore the trade-offs. Turn a blank whiteboard
            into a design you can defend.
          </p>
          <div className="sd-hero-actions">
            <Link className="sd-button" to={lessonPath(next)}>
              Enter the academy <span>↗</span>
            </Link>
            <Link className="sd-text-link" to="/system-design/playground">
              Open playground →
            </Link>
          </div>
          <div className="sd-hero-foot">
            <span>01 / Understand</span>
            <span>02 / Explore</span>
            <span>03 / Design</span>
          </div>
        </div>
        <ArchitectureHero />
      </header>
      <div className="sd-progress-strip">
        <div>
          <strong>
            {ready ? complete.length : "—"}
            <small> / {lessons.length}</small>
          </strong>
          <span>Published lessons completed</span>
        </div>
        <progress
          max={lessons.length}
          value={complete.length}
          aria-label="System design lesson completion"
        />
        <div>
          <strong>
            {
              lessons.filter((l) => get(`lesson-${l.slug}`, "bookmark", false))
                .length
            }
          </strong>
          <span>Saved for later</span>
        </div>
        <div>
          <strong>
            {
              lessons.filter((l) => {
                const due = get(`lesson-${l.slug}`, "reviewAt", 0);
                return due && due <= Date.now();
              }).length
            }
          </strong>
          <span>Ready for revision</span>
        </div>
      </div>
      {area === "overview" && (
        <>
          <section className="sd-continue">
            <div>
              <span className="sd-section-label">
                YOUR NEXT DESIGN DECISION
              </span>
              <h2>
                {recent.length
                  ? "Pick up where you left off."
                  : "Start with one request."}
              </h2>
              <p>
                {next.title} · {next.minutes} min · {next.track}
              </p>
              {prerequisite && (
                <p>
                  Next prerequisite:{" "}
                  <Link className="sd-text-link" to={lessonPath(prerequisite)}>
                    {prerequisite.title} →
                  </Link>
                </p>
              )}
              <Link className="sd-text-link" to={lessonPath(next)}>
                {recent.length ? "Continue learning" : "Begin the first lesson"}{" "}
                →
              </Link>
            </div>
            <div className="sd-paths">
              {(["HLD", "LLD"] as const).map((t) => (
                <Link key={t} to={`/system-design?area=${t.toLowerCase()}`}>
                  <span>{t === "HLD" ? "⑂" : "{ }"}</span>
                  <div>
                    <small>{t} LEARNING PATH</small>
                    <h3>
                      {t === "HLD"
                        ? "Think in architectures."
                        : "Think in responsibilities."}
                    </h3>
                    <p>
                      {
                        lessons.filter(
                          (l) =>
                            l.track === t &&
                            get(`lesson-${l.slug}`, "completedAt", 0),
                        ).length
                      }
                      /{lessons.filter((l) => l.track === t).length} published
                      lessons completed
                    </p>
                  </div>
                  <b>↗</b>
                </Link>
              ))}
            </div>
          </section>
          <div className="sd-section-heading">
            <div>
              <span className="sd-section-label">
                REAL DECISIONS, NOT JUST BOXES
              </span>
              <h2>Your architecture workbench.</h2>
            </div>
            <span>
              {lessons.length} complete lessons ·{" "}
              {lessons.reduce((n, l) => n + l.questionCount, 0)} interview
              questions
            </span>
          </div>
        </>
      )}
      {area !== "overview" && (
        <div className="sd-section-heading">
          <div>
            <span className="sd-section-label">
              {area === "learn" ? "BUILD YOUR FOUNDATIONS" : "DESIGN A SYSTEM"}
            </span>
            <h2>
              {area === "learn"
                ? "The ideas behind the architecture."
                : `${track} problem library.`}
            </h2>
            <p>
              Published lessons are ready to explore. Additional topics appear
              in the roadmap below.
            </p>
          </div>
          <Link className="sd-text-link" to="/system-design">
            Academy overview ↗
          </Link>
        </div>
      )}
      {area === "overview" && catalog?.problems && (
        <section className="sd-discovery">
          <span className="sd-section-label">CHOOSE YOUR NEXT CHALLENGE</span>
          <h2>From first design to distributed systems.</h2>
          <div className="sd-level-paths">
            {["SDE1", "SDE2", "SDE3"].map((level, i) => (
              <Link
                key={level}
                to={`/system-design?area=hld&type=&level=${level}`}
              >
                <strong>{level.replace("SDE", "SDE-")}</strong>
                <span>
                  {
                    [
                      "Model correctness before scale",
                      "Handle concurrency, retries and growth",
                      "Defend consistency, recovery and global trade-offs",
                    ][i]
                  }
                </span>
              </Link>
            ))}
          </div>
          <h3>Start with an expert reference.</h3>
          <div className="sd-problem-grid">
            {catalog.problems
              .filter((p) => p.status === "reference")
              .map((p) => (
                <ProblemCard key={p.id} problem={p} />
              ))}
          </div>
          <div className="sd-problem-actions">
            <Link
              className="sd-text-link"
              to="/system-design?area=hld&type=&collection=essential"
            >
              Essential 15 →
            </Link>
            <Link
              className="sd-text-link"
              to="/system-design?area=hld&type=&collection=atlassian"
            >
              Atlassian-style products →
            </Link>
            <Link
              className="sd-text-link"
              to="/system-design?area=hld&type=&collection=payments"
            >
              Payments engineering →
            </Link>
            <Link
              className="sd-text-link"
              to="/system-design?area=hld&type=&status=saved"
            >
              Bookmarked problems →
            </Link>
          </div>
        </section>
      )}
      <form
        className="sd-filters"
        onSubmit={(e) => e.preventDefault()}
        role="search"
      >
        <label className="sd-search">
          Search lessons
          <input
            type="search"
            placeholder="Try caching, Java, or concurrency…"
            value={query}
            onChange={(e) => update("q", e.target.value)}
          />
        </label>
        {area !== "hld" && area !== "lld" && (
          <label>
            Track
            <select
              value={track}
              onChange={(e) => update("track", e.target.value)}
            >
              <option>All</option>
              <option>HLD</option>
              <option>LLD</option>
            </select>
          </label>
        )}
        <label>
          Level
          <select
            value={level}
            onChange={(e) => update("level", e.target.value)}
          >
            <option>All</option>
            <option>Beginner</option>
            <option>Intermediate</option>
            <option>Advanced</option>
          </select>
        </label>
        <label className="sd-checkbox">
          <input
            type="checkbox"
            checked={saved}
            onChange={(e) => update("saved", e.target.checked ? "1" : "")}
          />{" "}
          Bookmarked
        </label>
      </form>
      <p className="sd-result-count" role="status">
        {filtered.length} published{" "}
        {filtered.length === 1 ? "lesson" : "lessons"}
      </p>
      <div className="sd-card-grid">
        {filtered.map((lesson) => (
          <LessonCard key={lesson.slug} lesson={lesson} />
        ))}
      </div>
      {!filtered.length && (
        <div className="sd-empty">
          <h3>No lessons match these filters.</h3>
          <p>
            Try another term, level, or track. Advanced problems are on the
            curriculum roadmap.
          </p>
          <button
            className="sd-button secondary"
            onClick={() => setParams(area === "overview" ? {} : { area })}
          >
            Clear filters
          </button>
        </div>
      )}
      <div className="sd-hub-lower">
        <section className="sd-recent">
          <span className="sd-section-label">YOUR LEARNING LOG</span>
          <h2>Recently explored.</h2>
          {recent.length ? (
            recent.slice(0, 4).map((l) => (
              <Link key={l.slug} to={lessonPath(l)}>
                <span>{l.track}</span>
                <div>
                  <strong>{l.title}</strong>
                  <small>
                    {new Date(
                      get(`lesson-${l.slug}`, "visitedAt", 0),
                    ).toLocaleDateString()}{" "}
                    ·{" "}
                    {get(`lesson-${l.slug}`, "completedAt", 0)
                      ? "Completed"
                      : "In progress"}
                    {get(`lesson-${l.slug}`, "reviewAt", 0) <= Date.now() &&
                    get(`lesson-${l.slug}`, "reviewAt", 0) > 0
                      ? " · Review due"
                      : ""}
                  </small>
                </div>
                <b>→</b>
              </Link>
            ))
          ) : (
            <p>
              Your learning log starts when you open a lesson. No invented
              streaks or progress.
            </p>
          )}
        </section>
        <section className="sd-interview-promo">
          <span className="sd-section-label">
            FROM UNDERSTANDING TO EXPLAINING
          </span>
          <h2>Meet the blank whiteboard.</h2>
          <p>
            Practice with a real deadline, your own architecture, and a
            structured self-review. Save your attempt and compare it with a
            reference design.
          </p>
          <Link className="sd-text-link" to="/system-design/interview">
            Start interview practice →
          </Link>
        </section>
      </div>
      <details className="sd-roadmap">
        <summary>
          <div>
            <span className="sd-section-label">THE CURRICULUM AHEAD</span>
            <h2>A broader field of decisions.</h2>
          </div>
          <span>See what is coming +</span>
        </summary>
        <p>
          These topics are coming soon. They are not published lessons or
          challenges yet. Related ideas may already appear in the complete case
          studies.
        </p>
        <div>
          {(["HLD", "LLD"] as const).map((t) => (
            <section key={t}>
              <h3>{t} curriculum</h3>
              {roadmap
                .filter(
                  (r) =>
                    r.track === t &&
                    (area !== "learn" || r.category === "Foundation"),
                )
                .map((r) => (
                  <div
                    className="sd-roadmap-row"
                    key={`${r.category}-${r.title}`}
                  >
                    <span>
                      {r.title}
                      <small>
                        {r.category} · {r.level}
                      </small>
                    </span>
                    <small>Coming soon</small>
                  </div>
                ))}
            </section>
          ))}
        </div>
      </details>
    </div>
  );
}
