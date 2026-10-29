import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAcademy } from "../state";
import { capacityEstimate } from "../pilot-model";
import type { Lesson, ProblemExperience as Experience } from "../types";
const Canvas = lazy(() => import("./ArchitectureCanvas"));
export function CapacityCalculator({
  initial,
}: {
  initial: Experience["capacity"];
}) {
  const [values, setValues] = useState(initial),
    estimates = capacityEstimate(values);
  const fields = [
    ["users", "Active users / sources per day", 1e10],
    ["requests", "Requests per user per day", 1e6],
    ["peak", "Peak multiplier", 1000],
    ["writePercent", "Write percentage", 100],
    ["bytes", "Bytes per stored write / response", 1e9],
    ["retentionDays", "Retention in days", 36500],
  ] as const;
  const format = (n: number) =>
    n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return (
    <section className="sd-capacity">
      <h3>Change the assumptions.</h3>
      <p>{initial.note}</p>
      <div className="sd-capacity-inputs">
        {fields.map(([key, label, max]) => (
          <label key={key}>
            {label}
            <input
              type="number"
              min={0}
              max={max}
              step={key === "writePercent" ? 0.1 : 1}
              value={values[key]}
              onChange={(e) =>
                setValues((v) => ({
                  ...v,
                  [key]: Math.min(
                    max,
                    Math.max(0, Number(e.target.value) || 0),
                  ),
                }))
              }
            />
          </label>
        ))}
      </div>
      <dl className="sd-capacity-output">
        <div>
          <dt>Average requests / second</dt>
          <dd>{format(estimates.averageQps)}</dd>
          <small>users × requests ÷ 86,400</small>
        </div>
        <div>
          <dt>Peak requests / second</dt>
          <dd>{format(estimates.peakQps)}</dd>
          <small>average QPS × peak multiplier</small>
        </div>
        <div>
          <dt>Writes / day</dt>
          <dd>{format(estimates.writes)}</dd>
          <small>daily requests × write % ÷ 100</small>
        </div>
        <div>
          <dt>Read : write ratio</dt>
          <dd>
            {estimates.readWriteRatio === null
              ? "No writes"
              : `${format(estimates.readWriteRatio)} : 1`}
          </dd>
          <small>read requests ÷ write requests</small>
        </div>
        <div>
          <dt>Raw retained storage · GB</dt>
          <dd>{format(estimates.storageGB)}</dd>
          <small>writes/day × bytes × days ÷ 10⁹</small>
        </div>
        <div>
          <dt>Illustrative peak payload · MB/s</dt>
          <dd>{format(estimates.peakMBps)}</dd>
          <small>peak QPS × bytes ÷ 10⁶</small>
        </div>
      </dl>
      <p className="sd-help">
        Decimal units. One stored record per write; assumes the same byte size
        for payload estimates. Indexes, replicas, compression and fan-out are
        excluded. These are teaching assumptions, not production measurements.
      </p>
      <button onClick={() => setValues(initial)}>Reset assumptions</button>
    </section>
  );
}
export function ExpertReplay({ lesson }: { lesson: Lesson }) {
  const x = lesson.experience!,
    { get, save, ready } = useAcademy(),
    id = `lesson-${lesson.slug}`;
  const [index, setIndex] = useState(() =>
      Math.max(0, Math.min(x.steps.length - 1, get(id, "walkthroughStep", 0))),
    ),
    [playing, setPlaying] = useState(false),
    [compare, setCompare] = useState(false);
  const current = x.steps[index],
    snapshot = x.snapshots.find((s) => s.id === current.snapshot)!;
  const move = (n: number) => {
    setIndex(n);
    void save(id, { walkthroughStep: n });
  };
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      if (index >= x.steps.length - 1) {
        setPlaying(false);
        return;
      }
      move(index + 1);
    }, 14000);
    return () => clearTimeout(timer);
  }, [playing, index]);
  return (
    <section className="sd-replay" aria-label="Expert interview walkthrough">
      <div className="sd-replay-heading">
        <div>
          <span className="sd-section-label">
            PREAUTHORED EXPERT WALKTHROUGH
          </span>
          <h2>{current.title}</h2>
          <p>
            Step {index + 1} of {x.steps.length} · {snapshot.title}
          </p>
        </div>
        <div className="sd-stage-controls">
          <button
            disabled={index === 0}
            onClick={() => {
              setPlaying(false);
              move(index - 1);
            }}
          >
            ← Previous step
          </button>
          <button
            aria-pressed={playing}
            onClick={() => {
              if (index === x.steps.length - 1) move(0);
              setPlaying((p) => !p);
            }}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <button
            disabled={index === x.steps.length - 1}
            onClick={() => {
              setPlaying(false);
              move(index + 1);
            }}
          >
            Next step →
          </button>
          <button
            onClick={() => {
              move(0);
              setPlaying(false);
            }}
          >
            Replay from start
          </button>
        </div>
      </div>
      <nav className="sd-replay-timeline" aria-label="Walkthrough timeline">
        {x.steps.map((s, i) => (
          <button
            key={s.id}
            aria-current={i === index ? "step" : undefined}
            onClick={() => {
              setPlaying(false);
              move(i);
            }}
          >
            <b>{String(i + 1).padStart(2, "0")}</b>
            {s.title}
          </button>
        ))}
      </nav>
      <div className="sd-replay-layout">
        <section className="sd-transcript" aria-label="Interview conversation">
          <h3>The conversation</h3>
          {current.dialogue.map((d, i) => (
            <div
              key={`${current.id}-${i}`}
              className={d.speaker === "Candidate" ? "is-candidate" : ""}
            >
              <span className="sd-section-label">{d.speaker}</span>
              <p>{d.text}</p>
            </div>
          ))}
          <p className="sd-help">
            Every response is authored course material. Playback advances every
            14 seconds; pause to read at your own pace.
          </p>
        </section>
        <div className="sd-replay-canvas">
          <Suspense fallback={<p role="status">Opening architecture…</p>}>
            <Canvas graph={snapshot.graph} title={snapshot.title} />
          </Suspense>
          <p>{snapshot.explanation}</p>
          <button aria-expanded={compare} onClick={() => setCompare((v) => !v)}>
            {compare ? "Hide" : "Compare with"} initial architecture
          </button>
          {compare && (
            <Suspense fallback={<p>Opening initial version…</p>}>
              <Canvas
                graph={x.snapshots[0].graph}
                title={`Initial: ${x.snapshots[0].title}`}
              />
            </Suspense>
          )}
        </div>
        <aside className="sd-reasoning">
          <span className="sd-section-label">ENGINEERING REASONING</span>
          <dl>
            <dt>Decision</dt>
            <dd>{current.decision}</dd>
            <dt>Why</dt>
            <dd>{current.reasoning}</dd>
            <dt>Alternative</dt>
            <dd>{current.alternative}</dd>
            <dt>Trade-off</dt>
            <dd>{current.tradeoff}</dd>
            <dt>Interview tip</dt>
            <dd>{current.tip}</dd>
          </dl>
          <p className="sd-help">
            {ready ? "Your position is saved." : "Loading your saved position…"}
          </p>
        </aside>
      </div>
    </section>
  );
}
export function GuidedDecisions({ lesson }: { lesson: Lesson }) {
  const x = lesson.experience!,
    { get, save, ready } = useAcademy(),
    id = `guided-${lesson.slug}`;
  const index = Math.max(0, Math.min(x.steps.length - 1, get(id, "step", 0))),
    step = x.steps[index];
  const chosen = get(id, `choice-${step.id}`, -1),
    revealed = get(id, `reveal-${step.id}`, false),
    hint = get(id, `hint-${step.id}`, false);
  return (
    <section className="sd-guided-experience">
      <span className="sd-section-label">
        GUIDED PRACTICE · {index + 1} / {x.steps.length}
      </span>
      <h2>{step.title}</h2>
      <p>{step.task}</p>
      <label>
        Your reasoning
        <textarea
          key={step.id}
          maxLength={5000}
          disabled={!ready}
          defaultValue={get(id, `note-${step.id}`, "")}
          onChange={(e) =>
            void save(id, {
              [`note-${step.id}`]: e.target.value,
              updatedAt: Date.now(),
            })
          }
        />
      </label>
      <fieldset>
        <legend>Choose an approach and inspect its conditions.</legend>
        {step.choices.map((c, i) => (
          <label key={c.label}>
            <input
              type="radio"
              name={`guided-${step.id}`}
              checked={chosen === i}
              disabled={!ready}
              onChange={() => void save(id, { [`choice-${step.id}`]: i })}
            />
            {c.label}
          </label>
        ))}
      </fieldset>
      {chosen >= 0 && step.choices[chosen] && (
        <p className="sd-callout" role="status">
          {step.choices[chosen].feedback}
        </p>
      )}
      <div className="sd-problem-actions">
        <button
          disabled={!ready}
          onClick={() => void save(id, { [`hint-${step.id}`]: !hint })}
        >
          {hint ? "Hide" : "Reveal"} hint
        </button>
        <button
          disabled={!ready}
          onClick={() => void save(id, { [`reveal-${step.id}`]: !revealed })}
        >
          {revealed ? "Hide" : "Show"} reference approach
        </button>
      </div>
      {hint && <p>{step.hint}</p>}
      {revealed && (
        <div className="sd-guided-reference">
          <p>{step.reasoning}</p>
          <p>
            <strong>Trade-off:</strong> {step.tradeoff}
          </p>
          <Suspense fallback={<p>Opening reference…</p>}>
            <Canvas
              graph={x.snapshots.find((s) => s.id === step.snapshot)!.graph}
              title={step.title}
            />
          </Suspense>
        </div>
      )}
      <div className="sd-stage-controls">
        <button
          disabled={!ready || index === 0}
          onClick={() => void save(id, { step: index - 1 })}
        >
          ← Previous decision
        </button>
        <span>
          {index + 1} / {x.steps.length}
        </span>
        <button
          disabled={!ready || index === x.steps.length - 1}
          onClick={() => void save(id, { step: index + 1 })}
        >
          Next decision →
        </button>
      </div>
      {index === x.steps.length - 1 && (
        <p className="sd-help">
          You have reached the final decision. Compare your reasoning with the
          reference, then try a timed self-assessment. These choices explain
          assumptions; they do not grade free-text answers.
        </p>
      )}
    </section>
  );
}
function FailureExplorer({ experience: x }: { experience: Experience }) {
  const [id, setId] = useState(x.failures[0].id),
    [reveal, setReveal] = useState(false),
    [hint, setHint] = useState(false);
  const f = x.failures.find((f) => f.id === id)!;
  return (
    <section className="sd-failure-explorer">
      <h3>What happens when it fails?</h3>
      <label>
        Failure scenario
        <select
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            setReveal(false);
            setHint(false);
          }}
        >
          {x.failures.map((f) => (
            <option key={f.id} value={f.id}>
              {f.title}
            </option>
          ))}
        </select>
      </label>
      <h4>{f.question}</h4>
      <div className="sd-problem-actions">
        <button onClick={() => setHint((h) => !h)}>Reveal a hint</button>
        <button aria-expanded={reveal} onClick={() => setReveal((v) => !v)}>
          {reveal ? "Hide recovery" : "Reveal recovery approach"}
        </button>
      </div>
      {hint && <p>{f.hint}</p>}
      {reveal && (
        <>
          <p>{f.answer}</p>
          <Suspense fallback={<p>Opening failure boundary…</p>}>
            <Canvas
              graph={x.snapshots.find((s) => s.id === f.snapshot)!.graph}
              title={`${f.title} · recovery boundary`}
            />
          </Suspense>
        </>
      )}
    </section>
  );
}
export default function ProblemLearning({ lesson }: { lesson: Lesson }) {
  const x = lesson.experience!,
    [params, setParams] = useSearchParams(),
    mode = params.get("mode") ?? "learn";
  const { get, save, ready } = useAcademy();
  return (
    <div className="sd-problem-learning">
      <div
        className="sd-learning-modes"
        role="group"
        aria-label="Learning experience"
      >
        <button
          aria-pressed={mode === "learn"}
          onClick={() => {
            const p = new URLSearchParams(params);
            p.delete("mode");
            setParams(p, { replace: true });
          }}
        >
          Understand the problem
        </button>
        <button
          aria-pressed={mode === "expert"}
          onClick={() => {
            const p = new URLSearchParams(params);
            p.set("mode", "expert");
            setParams(p, { replace: true });
          }}
        >
          Expert walkthrough
        </button>
        <Link
          to={`/system-design/interview?problem=${lesson.slug}&mode=guided`}
        >
          Guided practice ↗
        </Link>
        <a href="#lesson-reading">Read the detailed lesson ↓</a>
      </div>
      {mode === "expert" ? (
        <ExpertReplay lesson={lesson} />
      ) : (
        <>
          <section className="sd-reference-banner">
            <span className="sd-section-label">YOUR INTERVIEW QUESTION</span>
            <h2>{x.prompt}</h2>
            <p>
              <strong>A natural opening:</strong> “{x.opening}”
            </p>
            <div className="sd-problem-scope">
              <div>
                <h3>In scope</h3>
                <ul>
                  {x.scope.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3>Outside this design</h3>
                <ul>
                  {x.nonGoals.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
          <div className="sd-problem-scope">
            <section>
              <h3>Ask before drawing.</h3>
              {x.clarifications.map((c, i) => (
                <div className="sd-clarification" key={c.question}>
                  <p>
                    <strong>{c.question}</strong>
                  </p>
                  <label>
                    Your prediction
                    <input
                      maxLength={1000}
                      disabled={!ready}
                      defaultValue={get(
                        `lesson-${lesson.slug}`,
                        `clarify-${i}`,
                        "",
                      )}
                      onChange={(e) =>
                        void save(`lesson-${lesson.slug}`, {
                          [`clarify-${i}`]: e.target.value,
                        })
                      }
                    />
                  </label>
                  <details>
                    <summary>Reveal interviewer answer</summary>
                    <p>{c.answer}</p>
                    <p>
                      <strong>Why it matters:</strong> {c.why}
                    </p>
                  </details>
                </div>
              ))}
            </section>
            <section>
              <h3>Turn requirements into decisions.</h3>
              {x.requirements.map((r) => (
                <div className="sd-requirement" key={r.name}>
                  <span className="sd-section-label">{r.name}</span>
                  <h4>{r.target}</h4>
                  <p>{r.why}</p>
                </div>
              ))}
            </section>
          </div>
          <details className="sd-deep-dive">
            <summary>
              Back-of-the-envelope estimation · editable assumptions
            </summary>
            <CapacityCalculator initial={x.capacity} />
          </details>
          <details className="sd-deep-dive">
            <summary>Compare the technology decisions</summary>
            <div className="sd-decision-grid">
              {x.decisions.map((d) => (
                <section key={d.question}>
                  <h3>{d.question}</h3>
                  <p>
                    <strong>Reference choice:</strong> {d.choice}
                  </p>
                  <p>
                    <strong>Alternative:</strong> {d.alternative}
                  </p>
                  <p>
                    <strong>Trade-off:</strong> {d.tradeoff}
                  </p>
                </section>
              ))}
            </div>
          </details>
          <details className="sd-deep-dive">
            <summary>Explore failure and recovery scenarios</summary>
            <FailureExplorer experience={x} />
          </details>
          <details className="sd-deep-dive">
            <summary>Your 60–90 second interview conclusion</summary>
            <p>{x.summary}</p>
          </details>
        </>
      )}
    </div>
  );
}
