import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { useAcademy } from "../state";
import { remainingSeconds } from "../model";
import { validArchitecture } from "../graph-model";
import type { Architecture } from "../types";
import { useAcademyContent, useLesson } from "../ContentProvider";
import { SignInRequiredError, lessonPath } from "../catalog";
import { ExpertReplay, GuidedDecisions } from "../components/ProblemExperience";
const ArchitectureCanvas = lazy(
  () => import("../components/ArchitectureCanvas"),
);
const blank: Architecture = { nodes: [], edges: [], path: [] };
const prompts = [
  [
    "Requirements",
    "Who uses this system? State the three most important behaviors and two explicit non-goals.",
    "Separate functional behavior from latency, availability, consistency, and recovery targets. Ask what can be stale.",
  ],
  [
    "Scale & constraints",
    "Write the workload assumptions, their units, and the expected peak. For LLD, name the process and concurrency scope.",
    "For HLD: requests/day ÷ 86,400 gives average QPS. Peak needs a separate assumption. For LLD: a JVM monitor does not coordinate two processes.",
  ],
  [
    "Contracts & domain",
    "Define APIs or interfaces, ownership, state transitions, and the invariant you must never break.",
    "Examples: a unique short code under concurrent inserts; one active ticket per spot. State how errors and retries behave.",
  ],
  [
    "Architecture & flow",
    "Draw the simplest useful design. Walk one successful request or operation from entry to durable outcome.",
    "Add each component only when a requirement justifies it. Name what happens before and after a commit.",
  ],
  [
    "Failure deep dive",
    "Choose one timeout, crash, overload, or race. Describe what the caller knows and how the system recovers.",
    "A timeout can follow a successful commit. Consider idempotency, bounded retries, atomic allocation, and failure atomicity.",
  ],
  [
    "Trade-offs & review",
    "Compare an alternative, identify the current bottleneck, and say what evidence would justify the next change.",
    "Choose one meaningful trade-off rather than listing technologies. Include observability and operational ownership.",
  ],
] as const;
const rubric = [
  "I stated scope and non-goals",
  "My estimates use explicit assumptions and units",
  "I identified and protected a correctness invariant",
  "I traced a complete operation including failure",
  "I compared alternatives and explained a trade-off",
  "I described tests or signals that would validate the design",
  "I chose technologies for explicit requirements",
  "I identified the first likely bottleneck",
  "I addressed recovery and operational ownership",
  "I concluded with guarantees and remaining risks",
];
interface Draft {
  startedAt: number;
  minutes: number;
  guided: boolean;
  step: number;
  notes: string[];
  graph: Architecture;
  hints: number[];
}
interface Attempt extends Draft {
  finishedAt: number;
  reason: "submitted" | "timer";
  review: boolean[];
}
export default function PracticeStudio({
  interview = false,
}: {
  interview?: boolean;
}) {
  const { get, save, ready } = useAcademy();
  const [params, setParams] = useSearchParams();
  const { catalog } = useAcademyContent();
  const problem =
    catalog?.problems?.some(
      (p) => p.status === "reference" && p.lessonSlug === params.get("problem"),
    ) || params.get("problem") === "parking-lot"
      ? params.get("problem")!
      : "url-shortener";
  if (!ready)
    return (
      <div className="sd-loading" role="status">
        Opening your saved studio…
      </div>
    );
  return interview ? (
    <Interview
      key={problem}
      problem={problem}
      onProblem={(value) => {
        const next = new URLSearchParams(params);
        next.set("problem", value);
        setParams(next);
      }}
      get={get}
      save={save}
    />
  ) : (
    <Playground get={get} save={save} />
  );
}
type State = Pick<ReturnType<typeof useAcademy>, "get" | "save">;
function Playground({ get, save }: State) {
  const { catalog, loadLesson, loadCode } = useAcademyContent();
  const [template, setTemplate] = useState("");
  const [graph, setGraph] = useState<Architecture>(() => {
    const value = get("playground", "graph", blank);
    return validArchitecture(value) ? value : blank;
  });
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  const [importText, setImportText] = useState("");
  const [showImport, setShowImport] = useState(false);
  const loadStarter = async () => {
    try {
      const entry = catalog!.lessons.find((l) => l.slug === "url-shortener");
      if (!entry) throw new Error("The starter lesson is unavailable.");
      const lesson = await loadLesson(entry);
      if (!lesson.architecture) throw new Error("The starter is unavailable.");
      reset(lesson.architecture);
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "Could not open the starter.",
      );
    }
  };
  const loadTemplate = async () => {
    try {
      const entry = catalog!.templates?.find((t) => t.id === template);
      if (!entry) return;
      const value = JSON.parse(
        await loadCode({ ...entry, name: entry.id, language: "json" }),
      );
      if (value.id !== entry.id || !validArchitecture(value.graph))
        throw new Error("Invalid template.");
      reset(value.graph);
    } catch (e) {
      setMessage(
        e instanceof SignInRequiredError
          ? "Sign in to load templates. Your canvas has been kept."
          : "The template could not be loaded. Your canvas has been kept.",
      );
    }
  };
  const store = (next: Architecture) => {
    setMessage("Saving changes…");
    void save("playground", { graph: next, updatedAt: Date.now() }).then((ok) =>
      setMessage(
        ok
          ? "Changes saved on this device; account sync follows the header status."
          : "Changes could not be saved. See the message above.",
      ),
    );
  };
  const reset = (next: Architecture) => {
    setGraph(next);
    setRevision((r) => r + 1);
    store(next);
  };
  const exportGraph = async () => {
    const saved = get("playground", "graph", graph);
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            { format: "archmotive-architecture-1", graph: saved },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "my-architecture.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const importGraph = async () => {
    try {
      const raw = JSON.parse(importText);
      if (
        raw.format !== "archmotive-architecture-1" ||
        !validArchitecture(raw.graph)
      )
        throw new Error();
      reset(raw.graph);
      setShowImport(false);
      setImportText("");
    } catch {
      setMessage(
        "That is not a valid architecture export. Use the exported JSON format with at most 40 components and 100 connections.",
      );
    }
  };
  return (
    <div className="sd-studio">
      <header className="sd-studio-header">
        <span className="sd-section-label">THE ARCHITECTURE PLAYGROUND</span>
        <h1>
          A place to think
          <br />
          <em>in connections.</em>
        </h1>
        <p>
          Build a system, inspect its responsibilities, and save the decisions
          behind your diagram.
        </p>
      </header>
      <div className="sd-studio-actions">
        <button className="sd-button secondary" onClick={() => reset(blank)}>
          New blank canvas
        </button>
        <button
          className="sd-button secondary"
          onClick={() => void loadStarter()}
        >
          Load URL shortener starter
        </button>
        <button onClick={exportGraph}>Export JSON ↓</button>
        {!!catalog?.templates?.length && (
          <>
            <label>
              Architecture template
              <select
                value={template}
                onChange={(e) => setTemplate(e.target.value)}
              >
                <option value="">Choose a template</option>
                {catalog.templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={!template} onClick={() => void loadTemplate()}>
              Load selected template
            </button>
          </>
        )}
        <button onClick={() => setShowImport((v) => !v)}>Import JSON ↑</button>
      </div>
      {showImport && (
        <div className="sd-import">
          <label>
            Paste an Archmotive architecture export
            <textarea
              maxLength={150000}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
          </label>
          <button className="sd-button" onClick={() => void importGraph()}>
            Import architecture
          </button>
        </div>
      )}
      <p className="sd-help">
        This is a design whiteboard. Connections represent your intent; it does
        not deploy infrastructure or measure performance. New/starter replaces
        the current canvas—export first to keep another copy.
      </p>
      <div className="sd-playground-layout">
        <Suspense
          fallback={<div className="sd-loading">Loading the whiteboard…</div>}
        >
          <ArchitectureCanvas
            key={revision}
            graph={graph}
            editable
            onSave={store}
            title="Your architecture · locally saved"
          />
        </Suspense>
        <aside className="sd-notes">
          <span className="sd-section-label">THE DECISION RECORD</span>
          <h2>Give every box a reason.</h2>
          <label>
            Design notes
            <textarea
              defaultValue={get("playground", "notes", "")}
              maxLength={12000}
              onChange={(e) =>
                void save("playground", { notes: e.target.value })
              }
              placeholder="Requirements → invariant → flow → failure → trade-off"
            />
          </label>
          <div className="sd-callout">
            <strong>Review your own design</strong>
            <ul>
              <li>Where is the authoritative state?</li>
              <li>What if this request repeats?</li>
              <li>Which component saturates first?</li>
              <li>What can be removed?</li>
            </ul>
          </div>
          <Link className="sd-text-link" to="/system-design/interview">
            Try a structured interview →
          </Link>
          <p role="status">{message}</p>
        </aside>
      </div>
    </div>
  );
}
function Interview({
  problem,
  onProblem,
  get,
  save,
}: State & { problem: string; onProblem: (value: string) => void }) {
  const id = `interview-${problem}`;
  const { catalog } = useAcademyContent();
  const reference = catalog!.lessons.find((l) => l.slug === problem)!;
  const {
    lesson,
    error: lessonError,
    locked: lessonLocked,
    premium: lessonPremium,
    retry: retryLesson,
  } = useLesson(reference);
  const { openSignIn } = useApp();
  const [params] = useSearchParams();
  const [draft, setDraft] = useState<Draft | null>(() =>
    get(id, "draft", null),
  );
  const [history, setHistory] = useState<Attempt[]>(() =>
    get(id, "history", []),
  );
  const [mode, setMode] = useState(
    params.get("mode") === "guided"
      ? "guided"
      : params.get("mode") === "expert"
        ? "expert"
        : "timed",
  );
  const [minutes, setMinutes] = useState(45);
  const [now, setNow] = useState(Date.now());
  const [selected, setSelected] = useState(0);
  const [showReference, setShowReference] = useState(false);
  const initialGraph = useMemo(() => draft?.graph ?? blank, [draft?.startedAt]);
  const active = draft && !history.some((a) => a.startedAt === draft.startedAt);
  const remaining =
    draft && !draft.guided
      ? remainingSeconds(draft.startedAt, draft.minutes, now)
      : 0;
  const persist = (next: Draft) => {
    setDraft(next);
    void save(id, { draft: next });
  };
  const finish = (reason: Attempt["reason"]) => {
    if (!draft || !active) return;
    const attempt: Attempt = {
      ...draft,
      finishedAt: Date.now(),
      reason,
      review: rubric.map(() => false),
    };
    const next = [attempt, ...history].slice(0, 3);
    setHistory(next);
    setSelected(0);
    setDraft(null);
    setShowReference(false);
    void save(id, { draft: null, history: next });
  };
  useEffect(() => {
    if (!active || draft?.guided) return;
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [active, draft?.guided]);
  useEffect(() => {
    if (active && !draft?.guided && remaining === 0) finish("timer");
  });
  const start = () => {
    const next: Draft = {
      startedAt: Date.now(),
      minutes,
      guided: mode === "guided",
      step: 0,
      notes: prompts.map(() => ""),
      graph: blank,
      hints: [],
    };
    setNow(Date.now());
    persist(next);
  };
  const attempt = history[selected];
  if (!reference)
    return (
      <div className="sd-empty">
        <h1>This interview brief is temporarily unavailable.</h1>
        <Link to="/system-design">Return to the academy</Link>
      </div>
    );
  return (
    <div className="sd-studio">
      <header className="sd-studio-header">
        <span className="sd-section-label">
          INTERVIEW STUDIO — GUIDED PRACTICE
        </span>
        <h1>
          Build the design.
          <br />
          <em>Defend the decisions.</em>
        </h1>
        <p>
          Guided rehearsal or a timed whiteboard. Your work stays saved when you
          leave and return.
        </p>
      </header>
      <div className="sd-interview-disclaimer">
        Practice feedback is a structured self-review. This feature does not
        provide an AI grade or a verified competition score.
      </div>
      {!active && (
        <section className="sd-interview-setup">
          <label>
            Design brief
            <select value={problem} onChange={(e) => onProblem(e.target.value)}>
              {(
                catalog!.problems
                  ?.filter((p) => p.status === "reference")
                  .map((p) =>
                    catalog!.lessons.find((l) => l.slug === p.lessonSlug)!,
                  ) ??
                catalog!.lessons.filter((l) =>
                  ["url-shortener", "parking-lot"].includes(l.slug),
                )
              ).map((l) => (
                <option key={l.slug} value={l.slug}>
                  {l.track} · {l.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Practice mode
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="timed">Timed interview</option>
              <option value="guided">Guided rehearsal</option>
              <option value="expert">Learn with an expert</option>
            </select>
          </label>
          <label>
            Time budget
            <select
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
              disabled={mode !== "timed"}
            >
              <option value={30}>30 minutes</option>
              <option value={45}>45 minutes</option>
              <option value={60}>60 minutes</option>
            </select>
          </label>
          {(mode === "timed" ||
            (mode === "guided" && lesson && !lesson.experience)) && (
            <button className="sd-button" onClick={start}>
              Begin {mode === "guided" ? "rehearsal" : "interview"} →
            </button>
          )}
        </section>
      )}
      <section className="sd-brief">
        <span className="sd-section-label">
          YOUR PROMPT · {reference.track}
        </span>
        <h2>{reference.title}</h2>
        <p>{lesson?.experience?.prompt ?? reference.summary}</p>
      </section>
      {!active &&
        mode !== "timed" &&
        (lessonLocked ? (
          <p role="note">
            Guided and expert practice follow the full reference lesson.{" "}
            <button onClick={() => openSignIn("lesson")}>Sign in to continue</button>
          </p>
        ) : lessonPremium ? (
          <p role="note">
            🔒 Guided and expert practice for this case study are part of Premium. Timed practice stays open.{" "}
            <Link to="/premium">See Premium plans</Link>
          </p>
        ) : lessonError ? (
          <p role="alert">
            {lessonError} <button onClick={retryLesson}>Retry lesson</button>
          </p>
        ) : !lesson ? (
          <p role="status">Loading authored practice…</p>
        ) : lesson.experience ? (
          mode === "expert" ? (
            <ExpertReplay lesson={lesson} />
          ) : (
            <GuidedDecisions lesson={lesson} />
          )
        ) : mode === "expert" ? (
          <Link to={lessonPath(reference)}>Read the published reference</Link>
        ) : null)}
      {active && draft && (
        <>
          <div className="sd-interview-status">
            <span className="sd-live-dot" />
            <strong>
              {draft.guided
                ? "GUIDED REHEARSAL"
                : `${Math.floor(remaining / 60)
                    .toString()
                    .padStart(
                      2,
                      "0",
                    )}:${(remaining % 60).toString().padStart(2, "0")} remaining`}
            </strong>
            <span>
              Step {draft.step + 1} / {prompts.length}
            </span>
            <button
              className="sd-button secondary"
              onClick={() => finish("submitted")}
            >
              Finish & self-review →
            </button>
          </div>
          <div className="sd-interview-layout">
            <div className="sd-guided-panel">
              <nav aria-label="Interview steps">
                {prompts.map((p, i) => (
                  <button
                    key={p[0]}
                    aria-current={draft.step === i ? "step" : undefined}
                    onClick={() => persist({ ...draft, step: i })}
                  >
                    <span>{String(i + 1).padStart(2, "0")}</span>
                    {p[0]}
                  </button>
                ))}
              </nav>
              <h2>{prompts[draft.step][0]}</h2>
              <p>{prompts[draft.step][1]}</p>
              <label>
                Your reasoning
                <textarea
                  key={draft.step}
                  value={draft.notes[draft.step] ?? ""}
                  maxLength={5000}
                  onChange={(e) =>
                    persist({
                      ...draft,
                      notes: draft.notes.map((n, i) =>
                        i === draft.step ? e.target.value : n,
                      ),
                    })
                  }
                />
              </label>
              <button
                className="sd-text-link"
                onClick={() =>
                  persist({
                    ...draft,
                    hints: [...new Set([...draft.hints, draft.step])],
                  })
                }
              >
                Reveal a reasoning hint ↓
              </button>
              {draft.hints.includes(draft.step) && (
                <aside className="sd-callout">
                  <p>{prompts[draft.step][2]}</p>
                </aside>
              )}
              <div className="sd-stage-controls">
                <button
                  disabled={draft.step === 0}
                  onClick={() => persist({ ...draft, step: draft.step - 1 })}
                >
                  ← Previous
                </button>
                <button
                  disabled={draft.step === prompts.length - 1}
                  onClick={() => persist({ ...draft, step: draft.step + 1 })}
                >
                  Next →
                </button>
              </div>
              <p className="sd-help">
                The timer uses elapsed wall-clock time, including time away from
                the tab. This is personal practice, not a tamper-proof
                examination.
              </p>
            </div>
            <Suspense
              fallback={
                <div className="sd-loading">
                  Loading your interview whiteboard…
                </div>
              }
            >
              <ArchitectureCanvas
                key={draft.startedAt}
                graph={initialGraph}
                editable
                onSave={(graph) => persist({ ...draft, graph })}
                title="Interview whiteboard"
              />
            </Suspense>
          </div>
        </>
      )}
      {!active && attempt && (
        <section className="sd-attempt">
          <div className="sd-section-heading">
            <div>
              <span className="sd-section-label">
                YOUR SAVED ATTEMPTS · MOST RECENT THREE
              </span>
              <h2>Review the reasoning.</h2>
            </div>
            <label>
              Attempt
              <select
                value={selected}
                onChange={(e) => {
                  setSelected(Number(e.target.value));
                  setShowReference(false);
                }}
              >
                {history.map((a, i) => (
                  <option key={a.startedAt} value={i}>
                    {new Date(a.finishedAt).toLocaleString()} ·{" "}
                    {a.guided ? "Guided" : "Timed"}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p>
            {attempt.reason === "timer"
              ? "The time budget ended and this attempt was saved automatically."
              : "You finished and saved this attempt."}{" "}
            Elapsed:{" "}
            {Math.max(
              1,
              Math.round((attempt.finishedAt - attempt.startedAt) / 60000),
            )}{" "}
            min · {attempt.hints.length} hints opened.
          </p>
          <div className="sd-review-grid">
            <div>
              <h3>Self-review checklist</h3>
              <p>
                Check only the evidence present in your design. These marks are
                your assessment.
              </p>
              {rubric.map((item, i) => (
                <label className="sd-checkbox" key={item}>
                  <input
                    type="checkbox"
                    checked={!!attempt.review[i]}
                    onChange={(e) => {
                      const next = history.map((a, j) =>
                        j === selected
                          ? {
                              ...a,
                              review: rubric.map((_, k) =>
                                k === i ? e.target.checked : !!a.review[k],
                              ),
                            }
                          : a,
                      );
                      setHistory(next);
                      void save(id, { history: next });
                    }}
                  />
                  {item}
                </label>
              ))}
              <h3>One concrete next step</h3>
              <p>
                {rubric.filter((_, i) => attempt.review[i]).length} /{" "}
                {rubric.length} self-assessed criteria · your assessment, not
                automated grading.
              </p>
              <p>
                {rubric.every((_, i) => attempt.review[i])
                  ? "Compare your failure handling with the reference and defend a simpler alternative."
                  : `Revisit: ${rubric[rubric.findIndex((_, i) => !attempt.review[i])]}. Add a specific example to your next attempt.`}
              </p>
            </div>
            <div>
              <h3>Your written decisions</h3>
              {prompts.map((p, i) => (
                <details key={p[0]}>
                  <summary>{p[0]}</summary>
                  <p className="sd-preserve">
                    {attempt.notes[i] || "No notes recorded for this step."}
                  </p>
                </details>
              ))}
            </div>
          </div>
          <Suspense
            fallback={
              <div className="sd-loading">Opening saved architecture…</div>
            }
          >
            <ArchitectureCanvas
              key={attempt.startedAt}
              graph={attempt.graph}
              title="Saved attempt architecture"
            />
          </Suspense>
          <button
            className="sd-button secondary"
            onClick={() => setShowReference((v) => !v)}
          >
            {showReference
              ? "Hide reference direction"
              : "Compare with the reference →"}
          </button>
          {showReference && (
            <div className="sd-callout">
              <strong>A reference is one defensible direction.</strong>
              <p>{lesson?.experience?.summary ?? reference.summary}</p>
              <Link className="sd-text-link" to={lessonPath(reference)}>
                Read the complete walkthrough →
              </Link>
            </div>
          )}
        </section>
      )}
      {!active && !history.length && mode === "timed" && (
        <div className="sd-empty">
          <span className="sd-card-symbol">◷</span>
          <h2>Your first design starts here.</h2>
          <p>
            Choose a brief and begin. Finish an attempt to save its diagram,
            notes, and self-review.
          </p>
        </div>
      )}
    </div>
  );
}
