// The blocks of the Archmotive lesson format (docs/ACADEMY_FORMAT.md). Each is optional on a section;
// a lesson without them renders exactly as before.
import { createContext, lazy, Suspense, useContext, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useContent } from "@/app/ContentContext";
import { FREE_FOR_NOW, useOpenAccess } from "@/app/openAccess";
import type { CatalogEntry } from "@/content";
import type { Diagram, Lesson, Section } from "../types";

const MermaidDiagram = lazy(() => import("./MermaidDiagram"));
const SystemFigure = lazy(() => import("./SystemFigure"));
const LEVEL = { SDE1: "SDE-1", SDE2: "SDE-2", SDE3: "SDE-3" } as const;

/** Every figure of a lesson in reading order, so each one is numbered "Fig. N" wherever it appears. */
const FigureNumbers = createContext<Map<string, number>>(new Map());
export function FigureNumbering({ lesson, children }: { lesson: Lesson; children: ReactNode }) {
  const numbers = new Map<string, number>();
  for (const s of lesson.sections)
    for (const d of [s.diagram, ...(s.figures ?? []), ...(s.ladder ?? []).map((r) => r.figure)])
      if (d && !numbers.has(d.id)) numbers.set(d.id, numbers.size + 1);
  return <FigureNumbers.Provider value={numbers}>{children}</FigureNumbers.Provider>;
}

/** One numbered diagram. */
export function Figure({ diagram }: { diagram: Diagram }) {
  const n = useContext(FigureNumbers).get(diagram.id);
  return (
    <Suspense fallback={<p className="sd-figure-loading">Loading diagram…</p>}>
      {diagram.system ? (
        <SystemFigure diagram={{ ...diagram, system: diagram.system, title: n ? `Fig. ${n} · ${diagram.title}` : diagram.title }} />
      ) : (
        <MermaidDiagram diagram={n ? { ...diagram, title: `Fig. ${n} · ${diagram.title}` } : diagram} />
      )}
    </Suspense>
  );
}

/** The interviewer's line at this point in the conversation. */
export function Asks({ text }: { text: string }) {
  return (
    <div className="sd-asks">
      <span className="sd-fblock-label">THE INTERVIEWER ASKS</span>
      <p>“{text}”</p>
    </div>
  );
}

/** A marker of progress: what the reader can now do. */
export function Checkpoint({ text }: { text: string }) {
  return (
    <div className="sd-fblock sd-checkpoint" role="note">
      <span className="sd-fblock-label">✓ CHECKPOINT</span>
      <p>{text}</p>
    </div>
  );
}

/** Before the section's text: what it is and why it matters. */
export function OneLiner({ text }: { text: string }) {
  return (
    <div className="sd-fblock sd-oneliner">
      <span className="sd-fblock-label">THE ONE-LINER</span>
      <p>{text}</p>
    </div>
  );
}

/** After the section's text, in reading order: scope, the learner's turn, the ladder. */
export function ThinkingBlocks({ section }: { section: Section }) {
  return (
    <>
      {section.notInScope && (
        <aside className="sd-fblock sd-scope" aria-label="Not in scope">
          <span className="sd-fblock-label">NOT IN SCOPE</span>
          <ul>
            {section.notInScope.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </aside>
      )}
      {section.yourMove && (
        <details className="sd-fblock sd-move">
          <summary>
            <span className="sd-fblock-label">YOUR MOVE</span>
            <span className="sd-move-prompt">{section.yourMove.prompt}</span>
            <span className="sd-move-reveal">Think first, then show our take</span>
          </summary>
          <div className="sd-move-take">
            <strong>Our take</strong>
            <p>{section.yourMove.take}</p>
          </div>
        </details>
      )}
      {section.ladder && (
        <div className="sd-fblock sd-ladder">
          <span className="sd-fblock-label">ANSWER LADDER</span>
          {section.ladder.map((rung) => (
            <details key={rung.level} className={`sd-rung is-${rung.level.toLowerCase()}`}>
              <summary>
                <b>{LEVEL[rung.level]}</b> {rung.title ? <span>· {rung.title}</span> : "answer"}
              </summary>
              <p className={rung.detail ? "sd-rung-lead" : undefined}>{rung.answer}</p>
              {rung.detail?.map((p) => (
                <p key={p}>{p}</p>
              ))}
              {rung.figure && <Figure diagram={rung.figure} />}
              {rung.breaks && (
                <p className="sd-rung-breaks">
                  <strong>Where it stops being enough: </strong>
                  {rung.breaks}
                </p>
              )}
            </details>
          ))}
        </div>
      )}
    </>
  );
}

/** At the end of a section: the trap, real systems, what to say, and where to practise it. */
export function TakeawayBlocks({ section }: { section: Section }) {
  return (
    <>
      {section.trap && (
        <aside className="sd-fblock sd-trap" role="note">
          <span className="sd-fblock-label">⚠ INTERVIEW TRAP</span>
          <p>{section.trap}</p>
        </aside>
      )}
      {section.inProduction && (
        <aside className="sd-fblock sd-production" role="note">
          <span className="sd-fblock-label">IN PRODUCTION</span>
          <p>{section.inProduction}</p>
        </aside>
      )}
      {section.sayIt && (
        <blockquote className="sd-fblock sd-sayit">
          <span className="sd-fblock-label">SAY IT LIKE THIS</span>
          <p>“{section.sayIt}”</p>
        </blockquote>
      )}
      {section.breakIt?.length ? <BreakIt ids={section.breakIt} /> : null}
    </>
  );
}

function BreakIt({ ids }: { ids: string[] }) {
  const { entry } = useContent();
  const openAccess = useOpenAccess();
  const items = ids.map(entry).filter((e): e is CatalogEntry => !!e);
  if (!items.length) return null;
  return (
    <aside className="sd-fblock sd-breakit" aria-label="Break it yourself">
      <span className="sd-fblock-label">BREAK IT YOURSELF</span>
      <p>Recreate this failure in real code, then fix it:</p>
      <ul>
        {items.map((e) => (
          <li key={e.id}>
            <Link to={e.kind === "lab" ? `/lab/${e.slug}` : `/m/${e.id}`}>
              {e.kind === "chapter" ? `Chapter ${e.number}: ${e.title}` : e.title}
            </Link>
            <small>{e.premium ? (openAccess ? FREE_FOR_NOW : "🔒 Premium") : "Free"}</small>
          </li>
        ))}
      </ul>
    </aside>
  );
}

/** The heading that opens each numbered part of a lesson. */
export function PartHeading({ number, total, title }: { number: number; total: number; title: string }) {
  return (
    <div className="sd-part" id={`part-${number}`}>
      <span className="sd-section-label">
        PART {number} OF {total}
      </span>
      <h2>{title}</h2>
    </div>
  );
}
