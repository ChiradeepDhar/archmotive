import { LEVEL_LABEL, type Lab } from "@/content";
import { Badge, Button } from "@/ui/kit";

/** The incident as on-call received it: what happened, the evidence, how to reproduce, and hints on request. */
export function IncidentBrief({ lab, hintsShown, onShowHint, solved }: { lab: Lab; hintsShown: number; onShowHint: () => void; solved: boolean }) {
  return (
    <div className="am-protect-text space-y-4 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="accent">{LEVEL_LABEL[lab.level]}</Badge>
        <Badge>about {lab.minutes} min</Badge>
        <Badge>
          {lab.repo.files} files · {lab.repo.lines.toLocaleString()} lines
        </Badge>
      </div>
      <section>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">The incident</h2>
        {lab.incident.split(/\n\n+/).map((p, i) => (
          <p key={i} className="mt-2 leading-relaxed">
            {p}
          </p>
        ))}
      </section>
      <section>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Evidence</h2>
        <ul className="mt-2 space-y-2">
          {lab.evidence.map((e, i) => (
            <li key={i} className="rounded-md border border-line bg-panel-2 p-2.5">
              <div className="text-xs font-medium">{e.title}</div>
              {e.kind === "note" ? <p className="mt-1 text-xs italic leading-relaxed">“{e.body}”</p> : <pre className="mt-1 overflow-x-auto whitespace-pre font-mono text-[11px] leading-relaxed">{e.body}</pre>}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Reproduce it</h2>
        <p className="mt-2 text-xs leading-relaxed">{lab.reproduce}</p>
      </section>
      <section>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Done means</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs">
          <li>The incident is fixed.</li>
          <li>Existing behaviour is kept, including the repository's tests.</li>
          <li>The fix holds on situations you haven't seen.</li>
          <li>A test you add fails on the starting code and passes with your fix.</li>
          <li>You explain the reproduction, root cause, fix and validation.</li>
        </ol>
      </section>
      <section>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Hints</h2>
        <ol className="mt-2 space-y-2 text-xs">
          {lab.hints.slice(0, hintsShown).map((h, i) => (
            <li key={i} className="rounded-md bg-accent-soft/40 p-2.5 leading-relaxed">
              <span className="font-medium">Hint {i + 1}.</span> {h}
            </li>
          ))}
        </ol>
        {hintsShown < lab.hints.length && (
          <Button size="sm" variant="ghost" className="mt-1" onClick={onShowHint}>
            Show hint {hintsShown + 1} of {lab.hints.length}
          </Button>
        )}
      </section>
      {solved && (
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Takeaways</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
            {lab.takeaways.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
