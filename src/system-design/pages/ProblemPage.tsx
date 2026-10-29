import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAcademyContent } from "../ContentProvider";
import { useAcademy } from "../state";
import { lessonPath } from "../catalog";
import { problemProgressId } from "../pilot-model";
import { ProblemCard } from "./ProblemLibrary";
export default function ProblemPage() {
  const { id } = useParams();
  const { catalog } = useAcademyContent();
  const { get, save, ready } = useAcademy();
  const [variant, setVariant] = useState("");
  const p = catalog!.problems?.find((p) => p.id === id);
  if (!p)
    return (
      <div className="sd-empty">
        <h1>Problem not found</h1>
        <Link to="/system-design?area=hld">Browse the question library</Link>
      </div>
    );
  const lesson = catalog!.lessons.find((l) => l.slug === p.lessonSlug),
    key = problemProgressId(p),
    selected = p.variants.find((v) => v.id === variant) ?? p.variants[0];
  return (
    <div className="sd-problem-detail">
      <div className="sd-breadcrumb">
        <Link to="/system-design">Academy</Link> /{" "}
        <Link to={`/system-design?area=${p.type === "LLD" ? "lld" : "hld"}`}>
          Question library
        </Link>
      </div>
      <header className="sd-lesson-header">
        <div>
          <span className="sd-section-label">
            {p.type} · {p.domain} · {p.minutes} MIN{" "}
            {p.status === "planned" ? "PLANNED" : ""}
          </span>
          <h1>{p.title}</h1>
          <p>{p.summary}</p>
        </div>
        <button
          className="sd-button secondary"
          disabled={!ready}
          aria-pressed={get(key, "bookmark", false)}
          onClick={() =>
            void save(key, { bookmark: !get(key, "bookmark", false) })
          }
        >
          {get(key, "bookmark", false) ? "◆ Bookmarked" : "◇ Bookmark"}
        </button>
      </header>
      <section className="sd-reference-banner">
        <h2>
          {lesson
            ? "Start with the reference scope."
            : "This lesson is on the authoring roadmap."}
        </h2>
        <p>
          {lesson
            ? "Study the published scope, then use the variants below as extensions. Advanced variants are prompts, not separately completed solutions."
            : "The question, variants and recommended foundations are available. A complete solution, diagram walkthrough and guided exercise have not been published yet."}
        </p>
        {lesson && (
          <div className="sd-problem-actions">
            <Link className="sd-button" to={lessonPath(lesson)}>
              Learn the solution →
            </Link>
            {p.status === "reference" && (
              <>
                <Link
                  className="sd-button secondary"
                  to={`${lessonPath(lesson)}?mode=expert`}
                >
                  Watch expert walkthrough
                </Link>
                <Link
                  to={`/system-design/interview?problem=${lesson.slug}&mode=guided`}
                >
                  Practice step by step
                </Link>
                <Link to={`${lessonPath(lesson)}?mode=expert`}>
                  Explore diagrams
                </Link>
              </>
            )}
            <Link to={`${lessonPath(lesson)}#interview-theory`}>
              Interview questions
            </Link>
          </div>
        )}
      </section>
      <div className="sd-problem-scope">
        <section>
          <h2>One problem. Different constraints.</h2>
          <label>
            Scope variant
            <select
              value={selected.id}
              onChange={(e) => setVariant(e.target.value)}
            >
              {p.variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.level.replace("SDE", "SDE-")} · {v.title}
                </option>
              ))}
            </select>
          </label>
          <h3>{selected.title}</h3>
          <p>{selected.focus}</p>
          <p className="sd-help">
            Variant prompts are retained from the curated inventory. Product
            names describe practice themes, not verified company interview
            questions.
          </p>
          <div className="sd-tags">
            {p.concepts.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
        </section>
        <section>
          <h2>Recommended foundations</h2>
          <p>
            Choose what you need. You can open any published reference without
            completing an entire track.
          </p>
          {p.prerequisites.map((s) => {
            const l = catalog!.lessons.find((l) => l.slug === s)!;
            return (
              <p key={s}>
                <Link className="sd-text-link" to={lessonPath(l)}>
                  {get(`lesson-${s}`, "completedAt", 0) ? "✓" : "↗"} {l.title}
                </Link>
              </p>
            );
          })}
        </section>
      </div>
      <section>
        <h2>Related design decisions</h2>
        <div className="sd-problem-grid">
          {p.related
            .map((id) => catalog!.problems!.find((p) => p.id === id)!)
            .filter(Boolean)
            .map((p) => (
              <ProblemCard key={p.id} problem={p} />
            ))}
        </div>
      </section>
    </div>
  );
}
