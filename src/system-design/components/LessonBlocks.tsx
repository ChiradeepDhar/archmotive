// The blocks of the Archmotive lesson format (docs/ACADEMY_FORMAT.md). Each is optional on a section;
// a lesson without them renders exactly as before.
import { Link } from "react-router-dom";
import { useContent } from "@/app/ContentContext";
import type { CatalogEntry } from "@/content";
import type { Section } from "../types";

const LEVEL = { SDE1: "SDE-1", SDE2: "SDE-2", SDE3: "SDE-3" } as const;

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
                <b>{LEVEL[rung.level]}</b> answer
              </summary>
              <p>{rung.answer}</p>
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
            <small>{e.premium ? "🔒 Premium" : "Free"}</small>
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
