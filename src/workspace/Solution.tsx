import { useId, useMemo, useState } from "react";
import type { RevealedSolution } from "@/app/solutions";
import type { ProjectFiles } from "@/engine/types";
import { Markdown } from "@/ui/Markdown";
import { Modal } from "@/ui/Modal";
import { Badge, Button, Tabs, cx } from "@/ui/kit";
import { SourceDiff } from "./CodeEditor";

/** Asks before an unsolved exercise's solution is opened: doing so means the exercise awards no points. */
export function SolutionConfirm({
  title,
  lab,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  title: string;
  lab?: boolean;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [understood, setUnderstood] = useState(false);
  const id = useId();
  return (
    <Modal labelledBy={`${id}-title`} describedBy={`${id}-body`} onClose={onCancel}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-warn-soft text-warn">
          !
        </span>
        <div>
          <h2 id={`${id}-title`} className="text-lg font-semibold">
            View the solution?
          </h2>
          <p className="mt-0.5 text-xs text-muted">{title}</p>
        </div>
      </div>
      <div id={`${id}-body`} className="mt-4 space-y-3 text-sm">
        <p>
          You haven't solved this exercise yet. If you view the solution now, this exercise will award <strong>0 points</strong>, including if you solve it
          afterwards.
        </p>
        <p className="text-muted">Your code and progress stay as they are, and the next exercise still unlocks when you finish this one.</p>
        <div className="rounded-md border border-line bg-panel-2 p-3 text-xs">
          <div className="font-medium text-ink">What you'll see</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">
            <li>The approach, the root cause and why the fix works</li>
            <li>The starting code next to the fixed code</li>
            <li>An alternative approach</li>
            {lab && <li>Fixes that look right but fail, and why</li>}
          </ul>
        </div>
      </div>
      <label className="mt-4 flex cursor-pointer items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--am-accent)]" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
        <span>I understand this exercise will award 0 points.</span>
      </label>
      <p className="mt-2 text-xs text-muted">This is recorded on your account and can't be undone.</p>
      {error && (
        <p role="alert" className="mt-3 rounded-md bg-bad-soft p-2.5 text-xs text-bad">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="primary" data-autofocus onClick={onCancel}>
          Keep working
        </Button>
        <Button variant="danger" disabled={!understood || busy} onClick={onConfirm}>
          {busy ? "Opening…" : "View solution"}
        </Button>
      </div>
    </Modal>
  );
}

type SolutionTab = "approach" | "changes" | "alternative" | "mine";

/**
 * The solution: the editorial, the starting code next to the reference, how the alternative
 * differs, and the learner's own code against the reference.
 */
export function SolutionPanel({
  title,
  solution,
  starting,
  mine,
  cumulative,
  forfeit,
  dark,
  onClose,
}: {
  title: string;
  solution: RevealedSolution;
  /** The code the exercise starts from: a drill's starter, or the files a chapter adds. */
  starting: ProjectFiles;
  mine: ProjectFiles;
  /** The reference is the finished project of a multi-chapter track, so it can include later work. */
  cumulative: boolean;
  /** Opened before solving: this exercise awards no points. */
  forfeit: boolean;
  dark: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<SolutionTab>(solution.editorial ? "approach" : "changes");
  const files = useMemo(() => Object.keys(solution.reference).sort(), [solution.reference]);
  const [file, setFile] = useState(() => files.find((f) => starting[f] !== undefined && starting[f] !== solution.reference[f]) ?? files[0]);
  const hasAlternative = Object.keys(solution.alternative).length > 0;

  const tabs: { id: SolutionTab; label: string }[] = [
    { id: "approach", label: "Approach" },
    { id: "changes", label: "Before → after" },
    ...(hasAlternative ? [{ id: "alternative" as const, label: "Alternative" }] : []),
    { id: "mine", label: "Compare with mine" },
  ];
  const diff = (() => {
    if (!file) return null;
    const ref = solution.reference[file] ?? "";
    if (tab === "changes") return { original: starting[file] ?? "", modified: ref, left: starting[file] === undefined ? "Not in the starting code" : "Starting code", right: "Reference" };
    if (tab === "alternative") return { original: ref, modified: solution.alternative[file] ?? "", left: "Reference", right: "Alternative" };
    if (tab === "mine") return { original: mine[file] ?? "", modified: ref, left: mine[file] === undefined ? "Not in your project" : "Your code", right: "Reference" };
    return null;
  })();

  return (
    <section className="am-solution flex h-full min-h-0 flex-col" aria-label="Solution">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <h2 className="text-sm font-semibold">Solution</h2>
        <span className="truncate text-xs text-muted">{title}</span>
        {forfeit ? <Badge tone="warn">Solution viewed before solving · 0 points</Badge> : solution.solvedBefore && <Badge tone="ok">Solved first · points kept</Badge>}
        <Tabs label="Solution views" tabs={tabs} value={tab} onChange={setTab} className="ml-auto" />
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      {tab === "approach" ? (
        <div className="am-protect-text min-h-0 flex-1 overflow-auto px-4 py-3">
          {solution.editorial ? (
            <Markdown source={solution.editorial} className="max-w-3xl" />
          ) : (
            <p className="text-sm text-muted">The written walkthrough for this exercise is on its way. The reference and alternative code are under the other tabs.</p>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1" role="tablist" aria-label="Solution files">
            {files.map((f) => {
              const changed = tab === "changes" ? starting[f] !== solution.reference[f] : tab === "alternative" ? solution.alternative[f] !== solution.reference[f] : mine[f] !== solution.reference[f];
              return (
                <button key={f} role="tab" aria-selected={f === file} onClick={() => setFile(f)} className={cx("rounded px-2 py-0.5 font-mono text-xs", f === file ? "bg-panel-2 text-ink" : "text-muted hover:text-ink")}>
                  {f.replace(/^src\//, "")}
                  {changed && <span aria-label=" (differs)" className="ml-1 text-accent">•</span>}
                </button>
              );
            })}
            {diff && (
              <span className="ml-auto text-[11px] text-muted">
                {diff.left} ← → {diff.right}
              </span>
            )}
          </div>
          {cumulative && tab !== "alternative" && (
            <p className="border-b border-line bg-info-soft px-3 py-1.5 text-[11px] text-info">
              The reference is the finished project after the last chapter, so it can include work from later chapters. The Approach tab covers what matters here.
            </p>
          )}
          <div className="min-h-0 flex-1">{diff && file && <SourceDiff key={`${tab}:${file}`} scope={`solution-${tab}`} original={diff.original} modified={diff.modified} path={file} dark={dark} />}</div>
        </div>
      )}
    </section>
  );
}
