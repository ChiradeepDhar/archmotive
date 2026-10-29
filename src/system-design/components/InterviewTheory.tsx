import { useState } from "react";
import type { Lesson } from "../types";
export default function InterviewTheory({ lesson }: { lesson: Lesson }) {
  const [level, setLevel] = useState("All");
  const questions = (lesson.questions ?? []).filter(
    (q) => level === "All" || q.level === level,
  );
  return (
    <>
      {!!lesson.glossary?.length && (
        <section id="key-terms" className="sd-article-section sd-glossary">
          <span className="sd-section-label">BUILD THE VOCABULARY</span>
          <h2>Terms you should be able to explain.</h2>
          <dl>
            {lesson.glossary.map((term) => (
              <div key={term.term}>
                <dt>{term.term}</dt>
                <dd>{term.definition}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {!!lesson.questions?.length && (
        <section id="interview-theory" className="sd-article-section sd-theory">
          <div className="sd-theory-heading">
            <div>
              <span className="sd-section-label">
                THE INTERVIEW QUESTION BANK
              </span>
              <h2>Reason before revealing.</h2>
            </div>
            <label>
              Interview level
              <select value={level} onChange={(e) => setLevel(e.target.value)}>
                <option>All</option>
                <option>SDE1</option>
                <option>SDE2</option>
                <option>SDE3</option>
              </select>
            </label>
          </div>
          <p>
            Answer aloud first. Then compare your explanation, inspect the
            common trap, and work through the follow-up.
          </p>
          {questions.map((q, i) => (
            <details key={q.id} className="sd-theory-question">
              <summary>
                <span className="sd-theory-number">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span>
                  <small>{q.level} · THEORY & REASONING</small>
                  <strong>{q.prompt}</strong>
                </span>
                <b aria-hidden="true">+</b>
              </summary>
              <div className="sd-theory-answer">
                <span className="sd-section-label">A STRONG ANSWER</span>
                {q.answer.map((p) => (
                  <p key={p}>{p}</p>
                ))}
                <aside className="sd-theory-trap">
                  <strong>Common interview trap</strong>
                  <p>{q.trap}</p>
                </aside>
                <aside className="sd-callout">
                  <strong>Follow-up to practise</strong>
                  <p>{q.followUp}</p>
                </aside>
              </div>
            </details>
          ))}
        </section>
      )}
      {!!lesson.references?.length && (
        <section className="sd-article-section sd-references">
          <h2>Read the primary sources.</h2>
          <p>
            The explanations and worked examples above are original. Use these
            specifications and documentation to investigate the underlying
            guarantees.
          </p>
          <ul>
            {lesson.references.map((ref) => (
              <li key={ref.url}>
                <a href={ref.url} target="_blank" rel="noreferrer">
                  {ref.title} ↗
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
