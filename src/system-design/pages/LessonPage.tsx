import {
  Fragment,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { useContent } from "@/app/ContentContext";
import { FREE_FOR_NOW, useOpenAccess } from "@/app/openAccess";
import { PLANS, PREMIUM_INCLUDES, inr } from "@/app/plans";
import type { CatalogEntry } from "@/content";
import { useAcademy } from "../state";
import { lessonPath } from "../catalog";
import { useAcademyContent, useLesson } from "../ContentProvider";
import type { Lesson, LessonSummary } from "../types";
import InterviewTheory from "../components/InterviewTheory";
import { Asks, Checkpoint, Figure, FigureNumbering, OneLiner, PartHeading, TakeawayBlocks, ThinkingBlocks } from "../components/LessonBlocks";
import ProblemLearning from "../components/ProblemExperience";
const ArchitectureCanvas = lazy(
  () => import("../components/ArchitectureCanvas"),
);
const JavaReference = lazy(() => import("../components/CodeViewer"));
const CodeBlock = lazy(() =>
  import("../components/CodeViewer").then((m) => ({ default: m.CodeBlock })),
);
function LoadingDiagram() {
  return (
    <div className="sd-loading" role="status">
      Opening the interactive view…
    </div>
  );
}
function LessonExperience({ lesson }: { lesson: Lesson }) {
  const { catalog } = useAcademyContent();
  const lessons = catalog!.lessons;
  const { get, save, ready } = useAcademy();
  const { owner } = useApp();
  const id = `lesson-${lesson.slug}`;
  const [mobile, setMobile] = useState("read");
  const [sidebar, setSidebar] = useState(false);
  const [evolved, setEvolved] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [explorerWidth, setExplorerWidth] = useState(480);
  const visited = useRef("");
  const step = Math.min(
    Math.max(0, get(id, "stage", 0)),
    (lesson.stages?.length ?? 1) - 1,
  );
  const stage = lesson.stages?.[step];
  const done = !!get(id, "completedAt", 0);
  // The numbered parts of a lesson in the Archmotive format, in reading order (empty for older lessons).
  const parts = [...new Set(lesson.sections.flatMap((s) => (s.part ? [s.part] : [])))];
  const missing = lesson.prerequisites
    .map((slug) => lessons.find((l) => l.slug === slug))
    .filter(
      (p): p is LessonSummary =>
        !!p && !get(`lesson-${p.slug}`, "completedAt", 0),
    );
  const allPassed = lesson.quiz.every(
    (q) => get(id, `answer-${q.id}`, -1) === q.answer,
  );
  useEffect(() => {
    if (ready && visited.current !== `${owner}:${id}`) {
      visited.current = `${owner}:${id}`;
      void save(id, { visitedAt: Date.now() });
    }
  }, [ready, owner, id, save]);
  useEffect(() => {
    document.title = `${lesson.title} · System Design · Archmotive`;
  }, [lesson.title]);
  const graph =
    stage?.graph ?? (evolved ? lesson.evolved : lesson.architecture);
  const complete = async () => {
    if (!allPassed || (missing.length && !lesson.experience)) return;
    if (
      await save(id, {
        completedAt: get(id, "completedAt", Date.now()),
        reviewAt: Date.now() + 7 * 86400000,
      })
    )
      setFeedback(
        "Lesson completed. A revision is scheduled for seven days from now.",
      );
  };
  return (
    <div className="sd-lesson-page">
      <div className="sd-breadcrumb">
        <Link to="/system-design">Academy</Link>
        <span>/</span>
        <Link
          to={`/system-design?area=${lesson.type === "Foundation" ? "learn" : lesson.track.toLowerCase()}`}
        >
          {lesson.track} {lesson.type.toLowerCase()}s
        </Link>
        <span>/</span>
        <span>{lesson.title}</span>
      </div>
      <header className="sd-lesson-header">
        <div>
          <span className="sd-section-label">
            {lesson.track} · {lesson.level.toUpperCase()} · {lesson.minutes} MIN
          </span>
          <h1>{lesson.title}</h1>
          <p>{lesson.summary}</p>
        </div>
        <button
          className="sd-button secondary"
          disabled={!ready}
          aria-pressed={get(id, "bookmark", false)}
          onClick={() =>
            void save(id, { bookmark: !get(id, "bookmark", false) })
          }
        >
          {get(id, "bookmark", false) ? "◆ Bookmarked" : "◇ Bookmark"}
        </button>
      </header>
      {lesson.experience && <ProblemLearning lesson={lesson} />}
      <div id="lesson-reading" />
      <div className="sd-mobile-tools">
        <button aria-expanded={sidebar} onClick={() => setSidebar((v) => !v)}>
          ☷ Curriculum
        </button>
        <div role="group" aria-label="Lesson view">
          <button
            aria-pressed={mobile === "read"}
            onClick={() => setMobile("read")}
          >
            Read lesson
          </button>
          <button
            aria-pressed={mobile === "explore"}
            onClick={() => setMobile("explore")}
          >
            {graph ? "Explore diagram" : "Study tools"}
          </button>
        </div>
      </div>
      <div
        className={`sd-lesson-layout sd-view-${mobile}`}
        style={{ "--sd-explorer-width": `${explorerWidth}px` } as CSSProperties}
      >
        <aside
          className={`sd-curriculum ${sidebar ? "is-open" : ""}`}
          aria-label="Lesson curriculum"
        >
          <span className="sd-section-label">YOUR {lesson.track} PATH</span>
          {lessons
            .filter((l) => l.track === lesson.track)
            .map((l, i) => (
              <Link
                key={l.slug}
                className={l.slug === lesson.slug ? "is-active" : ""}
                to={lessonPath(l)}
                onClick={() => setSidebar(false)}
              >
                <span>
                  {get(`lesson-${l.slug}`, "completedAt", 0)
                    ? "✓"
                    : String(i + 1).padStart(2, "0")}
                </span>
                <div>
                  {l.title}
                  <small>
                    {l.type} · {l.minutes} min
                  </small>
                </div>
              </Link>
            ))}
          <nav aria-label="On this page">
            <span className="sd-section-label">IN THIS LESSON</span>
            {lesson.sections.map((s, i) => (
              <Fragment key={s.id}>
                {s.part && s.part !== lesson.sections[i - 1]?.part && (
                  <span className="sd-toc-part">
                    {parts.indexOf(s.part) + 1} · {s.part}
                  </span>
                )}
                <a
                  href={`#${s.id}`}
                  className={s.part ? "is-in-part" : undefined}
                  onClick={() => {
                    setMobile("read");
                    setSidebar(false);
                  }}
                >
                  {s.title}
                </a>
              </Fragment>
            ))}
            {!!lesson.glossary?.length && (
              <a
                href="#key-terms"
                onClick={() => {
                  setMobile("read");
                  setSidebar(false);
                }}
              >
                Key terms
              </a>
            )}
            {!!lesson.questions?.length && (
              <a
                href="#interview-theory"
                onClick={() => {
                  setMobile("read");
                  setSidebar(false);
                }}
              >
                Interview questions · {lesson.questions.length}
              </a>
            )}
            <a
              href="#knowledge-check"
              onClick={() => {
                setMobile("read");
                setSidebar(false);
              }}
            >
              Knowledge check
            </a>
          </nav>
        </aside>
        <FigureNumbering lesson={lesson}>
        <article className="sd-lesson-body">
          <section className="sd-outcomes">
            <span className="sd-section-label">
              WHAT YOU WILL BE ABLE TO DO
            </span>
            <ul>
              {lesson.outcomes.map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
          </section>
          {missing.length > 0 && (
            <div className="sd-prerequisites">
              <strong>
                {lesson.experience
                  ? "Recommended foundations. Study at your own pace."
                  : "Preview freely. Build the foundations before completing."}
              </strong>
              <p>
                {lesson.experience
                  ? "Revisit these concepts whenever you need them:"
                  : "Completion unlocks after these prerequisites:"}
              </p>
              {missing.map((l) => (
                <Link key={l.slug} to={lessonPath(l)}>
                  ◌ {l.title} →
                </Link>
              ))}
            </div>
          )}
          {lesson.sections.map((section, i) => (
            <Fragment key={section.id}>
            {section.part && section.part !== lesson.sections[i - 1]?.part && (
              <PartHeading number={parts.indexOf(section.part) + 1} total={parts.length} title={section.part} />
            )}
            <section
              id={section.id}
              className={section.part ? "sd-article-section is-in-part" : "sd-article-section"}
            >
              {section.part ? <h3>{section.title}</h3> : <h2>{section.title}</h2>}
              {section.asks && <Asks text={section.asks} />}
              {section.oneLiner && <OneLiner text={section.oneLiner} />}
              {section.paragraphs.map((p) => (
                <p key={p}>{p}</p>
              ))}
              {section.bullets && (
                <ul>
                  {section.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              )}
              {section.figures?.map((d) => <Figure key={d.id} diagram={d} />)}
              <ThinkingBlocks section={section} />
              {section.callout && (
                <aside className="sd-callout">
                  <strong>{section.callout.title}</strong>
                  <p>{section.callout.text}</p>
                </aside>
              )}
              {section.table && (
                <div
                  className="sd-table-scroll"
                  tabIndex={0}
                  role="region"
                  aria-label={`${section.title} table`}
                >
                  <table>
                    <thead>
                      <tr>
                        {section.table.headers.map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {section.table.rows.map((row, i) => (
                        <tr key={i}>
                          {row.map((cell, j) => (
                            <td key={j}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {section.diagram && <Figure diagram={section.diagram} />}
              {section.code && (
                <Suspense fallback={<LoadingDiagram />}>
                  <CodeBlock {...section.code} />
                </Suspense>
              )}
              {lesson.java && section.id === "implementation" && (
                <Suspense fallback={<LoadingDiagram />}>
                  <JavaReference files={lesson.examples ?? []} />
                </Suspense>
              )}
              <TakeawayBlocks section={section} />
              {section.checkpoint && <Checkpoint text={section.checkpoint} />}
            </section>
            </Fragment>
          ))}
          <InterviewTheory lesson={lesson} />
          {lesson.practice?.length ? <PractiseThis ids={lesson.practice} /> : null}
          <section id="knowledge-check" className="sd-quiz">
            <span className="sd-section-label">CHECK YOUR REASONING</span>
            <h2>Explain the decision.</h2>
            {lesson.quiz.map((q) => {
              const answer = get(id, `answer-${q.id}`, -1);
              return (
                <fieldset key={q.id}>
                  <legend>{q.prompt}</legend>
                  {q.options.map((option, i) => (
                    <label key={option}>
                      <input
                        type="radio"
                        name={`${id}-${q.id}`}
                        checked={answer === i}
                        disabled={!ready}
                        onChange={() =>
                          void save(id, { [`answer-${q.id}`]: i })
                        }
                      />
                      <span>{option}</span>
                    </label>
                  ))}
                  {answer >= 0 && (
                    <p
                      role="status"
                      className={
                        answer === q.answer ? "sd-correct" : "sd-try-again"
                      }
                    >
                      {answer === q.answer
                        ? "✓ Correct. "
                        : "Revisit the reasoning. "}
                      {q.explanation}
                    </p>
                  )}
                </fieldset>
              );
            })}
            <button
              className="sd-button"
              disabled={
                !ready ||
                !allPassed ||
                (!!missing.length && !lesson.experience) ||
                done
              }
              onClick={() => void complete()}
            >
              {done ? "✓ Lesson completed" : "Complete lesson"}
            </button>
            {!done && (
              <p className="sd-help">
                {missing.length && !lesson.experience
                  ? "Complete the prerequisite lessons and answer the checks correctly to finish."
                  : "Answer each knowledge check correctly to complete this lesson."}
              </p>
            )}
            {feedback && <p role="status">{feedback}</p>}
            {done && (
              <button
                className="sd-text-link"
                onClick={() =>
                  void save(id, { reviewAt: Date.now() + 7 * 86400000 })
                }
              >
                I reviewed this · schedule again in 7 days →
              </button>
            )}
          </section>
        </article>
        </FigureNumbering>
        <aside className="sd-explorer" aria-label="Interactive learning tools">
          <div className="sd-explorer-inner">
            <label className="sd-explorer-resize">
              Explorer width
              <input
                type="range"
                min="360"
                max="700"
                step="20"
                value={explorerWidth}
                onChange={(e) => setExplorerWidth(Number(e.target.value))}
                aria-label="Explorer panel width"
              />
            </label>
            {lesson.stages && (
              <>
                <div className="sd-stage-label">
                  <span>EVOLVING ARCHITECTURE</span>
                  <b>
                    {String(step + 1).padStart(2, "0")} / {lesson.stages.length}
                  </b>
                </div>
                <div
                  className="sd-stage-timeline"
                  role="group"
                  aria-label="Architecture stages"
                >
                  {lesson.stages.map((s, i) => (
                    <button
                      key={s.title}
                      aria-label={`Stage ${i + 1}: ${s.title}`}
                      aria-pressed={step === i}
                      onClick={() => void save(id, { stage: i })}
                      disabled={!ready}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
                <div className="sd-stage-controls">
                  <button
                    disabled={!ready || step === 0}
                    onClick={() => void save(id, { stage: step - 1 })}
                  >
                    ← Previous
                  </button>
                  <button
                    disabled={!ready || step === lesson.stages.length - 1}
                    onClick={() => void save(id, { stage: step + 1 })}
                  >
                    Next stage →
                  </button>
                </div>
                <h2 className="sd-stage-title">{stage?.title}</h2>
              </>
            )}
            {lesson.evolved && (
              <div
                className="sd-segmented"
                role="group"
                aria-label="Architecture complexity"
              >
                <button
                  aria-pressed={!evolved}
                  onClick={() => setEvolved(false)}
                >
                  Minimal design
                </button>
                <button aria-pressed={evolved} onClick={() => setEvolved(true)}>
                  Evolved read path
                </button>
              </div>
            )}
            {graph && (
              <Suspense fallback={<LoadingDiagram />}>
                <ArchitectureCanvas
                  graph={graph}
                  added={stage?.added}
                  title={
                    stage
                      ? `Stage ${step + 1} · Request explorer`
                      : "Architecture request explorer"
                  }
                />
              </Suspense>
            )}
            {stage && (
              <section className="sd-stage-reasoning">
                <dl>
                  <dt>The pressure</dt>
                  <dd>{stage.pressure}</dd>
                  <dt>What changes</dt>
                  <dd>{stage.change}</dd>
                  <dt>What improves</dt>
                  <dd>{stage.benefit}</dd>
                  <dt>New complexity</dt>
                  <dd>{stage.cost}</dd>
                </dl>
                <aside className="sd-callout">
                  <strong>Think like the interviewer</strong>
                  <p>{stage.question}</p>
                </aside>
              </section>
            )}
            {!graph && (
              <section className="sd-study-card">
                <span className="sd-section-label">ACTIVE LEARNING</span>
                <h2>Give the idea a boundary.</h2>
                <p>
                  Before moving on, write one invariant, one failure mode, and
                  one reason to choose a simpler approach.
                </p>
                <Link className="sd-text-link" to="/system-design/playground">
                  Sketch it in the playground →
                </Link>
                {lesson.type === "Case study" && (
                  <Link
                    className="sd-text-link"
                    to={`/system-design/interview?problem=${lesson.slug}`}
                  >
                    Practice this interview →
                  </Link>
                )}
              </section>
            )}
            <section className="sd-notes">
              <label>
                Self-assessed confidence
                <select
                  disabled={!ready}
                  value={get(id, "confidence", "")}
                  onChange={(e) =>
                    void save(id, { confidence: e.target.value })
                  }
                >
                  <option value="">Not assessed yet</option>
                  <option value="revisit">I need another walkthrough</option>
                  <option value="explain">
                    I can explain the main choices
                  </option>
                  <option value="defend">
                    I can defend failures and alternatives
                  </option>
                </select>
              </label>
              <label htmlFor="sd-lesson-notes">
                <span className="sd-section-label">YOUR DESIGN NOTES</span>
                <h3>What would you defend?</h3>
              </label>
              <textarea
                id="sd-lesson-notes"
                key={`${owner}-${id}`}
                disabled={!ready}
                maxLength={12000}
                defaultValue={get(id, "notes", "")}
                onChange={(e) => void save(id, { notes: e.target.value })}
                placeholder="Assumptions, unanswered questions, and trade-offs…"
              />
              <p>
                Saved with your learning.{" "}
                {get(id, "reviewAt", 0) > 0
                  ? `Next revision: ${new Date(get(id, "reviewAt", 0)).toLocaleDateString()}.`
                  : "Complete the lesson to schedule a revision."}
              </p>
              <div className="sd-problem-actions">
                <button
                  disabled={!ready}
                  onClick={() =>
                    void save(id, { reviewAt: Date.now() + 86400000 })
                  }
                >
                  Review tomorrow
                </button>
                <button
                  disabled={!ready}
                  onClick={() =>
                    void save(id, { reviewAt: Date.now() + 7 * 86400000 })
                  }
                >
                  Review in a week
                </button>
              </div>
            </section>
          </div>
        </aside>
      </div>
    </div>
  );
}
/** Links from a lesson to the practice problems that put it to work in real code. */
function PractiseThis({ ids }: { ids?: string[] }) {
  const { entry } = useContent();
  const openAccess = useOpenAccess();
  const items = (ids ?? []).map(entry).filter((e): e is CatalogEntry => !!e);
  if (!items.length) return null;
  return (
    <section className="sd-practise" aria-labelledby="practise-this">
      <span className="sd-section-label">PRACTISE THIS</span>
      <h2 id="practise-this">Put it to work in real code.</h2>
      <ul>
        {items.map((e) => (
          <li key={e.id}>
            <Link to={e.kind === "lab" ? `/lab/${e.slug}` : `/m/${e.id}`}>
              {e.kind === "chapter" ? `Chapter ${e.number}: ${e.title}` : e.title}
            </Link>
            <small>
              {e.kind === "lab" ? "Repository lab" : e.kind === "chapter" ? "Chapter" : "Drill"} · {e.minutes} min ·{" "}
              {e.premium ? (openAccess ? FREE_FOR_NOW : "Premium") : "Free"}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}
/**
 * The catalog's public preview, then what opens the rest: a sign-in prompt for a visitor, or the
 * Premium panel for a learner without Premium.
 */
function LessonPreview({ entry, premium = false }: { entry: LessonSummary; premium?: boolean }) {
  const { openSignIn } = useApp();
  // Open access (migration 0021): a Premium case study only needs an account, like a free one.
  const openAccess = useOpenAccess();
  const paid = entry.access === "premium" && !openAccess;
  const rest = (entry.outline ?? []).filter((t) => t !== entry.preview?.title);
  return (
    <div className="sd-lesson-page">
      <div className="sd-breadcrumb">
        <Link to="/system-design">Academy</Link>
        <span>/</span>
        <span>{entry.title}</span>
      </div>
      <header className="sd-lesson-header">
        <div>
          <span className="sd-section-label">
            {entry.track} · {entry.level.toUpperCase()} · {entry.minutes} MIN
            {entry.access === "premium" ? " · PREMIUM" : ""}
          </span>
          <h1>{entry.title}</h1>
          <p>{entry.summary}</p>
        </div>
      </header>
      <article className="sd-lesson-body sd-lesson-preview">
        <section className="sd-outcomes">
          <span className="sd-section-label">WHAT YOU WILL BE ABLE TO DO</span>
          <ul>
            {entry.outcomes.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </section>
        {entry.preview && (
          <section aria-label="Preview">
            <h2>{entry.preview.title}</h2>
            {entry.preview.paragraphs.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </section>
        )}
        {/* The rest of the lesson as a frosted glimpse: real section titles (public in the catalog),
            placeholder lines for the text, which only reaches learners who may read it. */}
        <section className="sd-glimpse" aria-labelledby="lesson-outline">
          <span id="lesson-outline" className="sd-section-label">
            {rest.length ? `${rest.length + 1} SECTIONS` : "THE FULL LESSON"}
            {entry.questionCount ? ` · ${entry.questionCount} INTERVIEW QUESTIONS` : ""}
            {entry.java ? " · JAVA REFERENCE" : ""}
          </span>
          <ol className="sd-glimpse-outline">
            {(rest.length ? rest : ["", "", ""]).slice(0, 8).map((title, i) => (
              <li key={`${i}-${title}`}>
                {title && <h3>{title}</h3>}
                <div className="sd-glimpse-lines" aria-hidden="true">
                  <i style={{ width: `${[92, 78, 86, 70][i % 4]}%` }} />
                  <i style={{ width: `${[64, 88, 58, 81][i % 4]}%` }} />
                  <i style={{ width: `${[48, 55, 72, 40][i % 4]}%` }} />
                </div>
              </li>
            ))}
          </ol>
          <div className="sd-glimpse-gate">
            {premium ? (
              <section className="am-unlock" aria-labelledby="lesson-unlock">
                <h2 id="lesson-unlock">
                  <span aria-hidden="true">🔒 </span>Unlock this case study with Premium
                </h2>
                <ul>
                  {PREMIUM_INCLUDES.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
                <Link to="/premium" className="am-unlock-cta">
                  See Premium plans
                </Link>
                <p className="am-unlock-note">
                  One-time passes from {inr(PLANS[0].rupees)}. No auto-renewal. The foundations and the free case
                  studies stay open to you either way.
                </p>
              </section>
            ) : (
              <section className="am-unlock" role="note" aria-labelledby="lesson-signin">
                <h2 id="lesson-signin">
                  {paid ? (
                    <>
                      <span aria-hidden="true">🔒 </span>A Premium case study
                    </>
                  ) : entry.access === "premium" ? (
                    "A Premium case study, free for now"
                  ) : (
                    "Keep reading with a free account"
                  )}
                </h2>
                <p className="mt-2 text-sm">
                  The full lesson
                  {entry.questionCount ? `, ${entry.questionCount} interview questions` : ""}
                  {entry.java ? ", the Java reference code" : ""} and your notes and progress open once you sign in
                  {paid ? " with Premium" : ""}.{!paid && entry.access === "premium" ? " Free with an account for a limited time." : ""}
                </p>
                <button className="am-unlock-cta" onClick={() => openSignIn("lesson")}>
                  Sign in to read the full lesson
                </button>
                {paid && (
                  <Link to="/premium" className="am-premium-secondary ml-4">
                    See Premium plans →
                  </Link>
                )}
              </section>
            )}
          </div>
        </section>
      </article>
    </div>
  );
}
export default function LessonPage() {
  const { slug } = useParams();
  const { pathname } = useLocation();
  const { ready } = useAcademy();
  const { catalog } = useAcademyContent();
  const entry = catalog!.lessons.find((l) => l.slug === slug);
  const { lesson, error, locked, premium, retry } = useLesson(entry);
  if (!entry || lessonPath(entry) !== pathname.replace(/\/$/, ""))
    return (
      <div className="sd-empty">
        <h1>This lesson is not published.</h1>
        <Link to="/system-design">Explore the published curriculum →</Link>
      </div>
    );
  if (locked || premium) return <LessonPreview entry={entry} premium={premium} />;
  if (error)
    return (
      <div className="sd-empty" role="alert">
        <h1>This lesson could not be loaded.</h1>
        <p>{error}</p>
        <button className="sd-button" onClick={retry}>
          Try again
        </button>
      </div>
    );
  if (!ready || !lesson)
    return (
      <div className="sd-loading" role="status">
        Opening your saved learning…
      </div>
    );
  return <LessonExperience key={slug} lesson={lesson} />;
}
