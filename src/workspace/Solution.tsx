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

type SolutionTab = "walkthrough" | "mine" | "starting" | "alternative";

/**
 * The solution: the walkthrough (approach and numbered steps), your code against the solution,
 * the starting code against the solution, and the alternative. "Use this solution" puts the
 * solution's files into the project, after saving the current code as a checkpoint.
 */
export function SolutionPanel({
  title,
  solution,
  starting,
  mine,
  forfeit,
  dark,
  onApply,
  onClose,
}: {
  title: string;
  solution: RevealedSolution;
  /** The code the exercise starts from: a drill's starter, or the files a chapter adds. */
  starting: ProjectFiles;
  mine: ProjectFiles;
  /** Opened before solving: this exercise awards no points. */
  forfeit: boolean;
  dark: boolean;
  onApply: (files: ProjectFiles) => Promise<void>;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<SolutionTab>(solution.editorial ? "walkthrough" : "mine");
  const [confirmApply, setConfirmApply] = useState(false);
  const [applying, setApplying] = useState(false);
  const files = useMemo(() => Object.keys(solution.reference).sort(), [solution.reference]);
  const changedInMine = files.filter((f) => mine[f] !== solution.reference[f]);
  const [file, setFile] = useState(() => changedInMine[0] ?? files[0]);
  const hasAlternative = Object.keys(solution.alternative).length > 0;
  const hasStarting = files.some((f) => starting[f] !== undefined);
  const added = files.filter((f) => mine[f] === undefined);
  const id = useId();

  const tabs: { id: SolutionTab; label: string }[] = [
    { id: "walkthrough", label: "Walkthrough" },
    { id: "mine", label: "Your code → solution" },
    ...(hasStarting ? [{ id: "starting" as const, label: "Starting code → solution" }] : []),
    ...(hasAlternative ? [{ id: "alternative" as const, label: "Alternative" }] : []),
  ];
  const diff = (() => {
    if (!file) return null;
    const ref = solution.reference[file] ?? "";
    if (tab === "mine") return { original: mine[file] ?? "", modified: ref, left: mine[file] === undefined ? "Not in your project yet" : "Your code", right: "Solution" };
    if (tab === "starting") return { original: starting[file] ?? "", modified: ref, left: starting[file] === undefined ? "Not in the starting code" : "Starting code", right: "Solution" };
    if (tab === "alternative") return { original: ref, modified: solution.alternative[file] ?? "", left: "Solution", right: "Alternative" };
    return null;
  })();

  const apply = async () => {
    setApplying(true);
    try {
      await onApply(solution.reference);
      setConfirmApply(false);
    } finally {
      setApplying(false);
    }
  };

  return (
    <section className="am-solution flex h-full min-h-0 flex-col" aria-label="Solution">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <h2 className="text-sm font-semibold">Solution</h2>
        <span className="truncate text-xs text-muted">{title}</span>
        {forfeit ? <Badge tone="warn">Viewed before solving · 0 points</Badge> : solution.solvedBefore && <Badge tone="ok">Solved first · points kept</Badge>}
        <Tabs label="Solution views" tabs={tabs} value={tab} onChange={setTab} className="ml-auto" />
        <Button size="sm" variant="primary" onClick={() => setConfirmApply(true)}>
          Use this solution
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      {tab === "walkthrough" ? (
        <div className="am-protect-text min-h-0 flex-1 overflow-auto px-4 py-3">
          <p className="mb-3 max-w-3xl rounded-md border border-line bg-panel-2 px-3 py-2 text-xs text-muted">
            Follow the steps in order, or choose <strong className="text-ink">Use this solution</strong> to put the finished code in your project. Then run the scenario.
          </p>
          {solution.editorial ? (
            <Markdown source={solution.editorial} className="max-w-3xl" />
          ) : (
            <p className="text-sm text-muted">The written walkthrough for this exercise is on its way. The solution code is under the other tabs.</p>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1" role="tablist" aria-label="Solution files">
            {files.map((f) => {
              const base = tab === "mine" ? mine[f] : tab === "starting" ? starting[f] : solution.reference[f];
              const other = tab === "alternative" ? solution.alternative[f] : solution.reference[f];
              return (
                <button key={f} role="tab" aria-selected={f === file} onClick={() => setFile(f)} className={cx("rounded px-2 py-0.5 font-mono text-xs", f === file ? "bg-panel-2 text-ink" : "text-muted hover:text-ink")}>
                  {f.replace(/^src\//, "")}
                  {base !== other && (
                    <span aria-label=" (differs)" className="ml-1 text-accent">
                      •
                    </span>
                  )}
                </button>
              );
            })}
            {diff && (
              <span className="ml-auto text-[11px] text-muted">
                {diff.left} ← → {diff.right}
              </span>
            )}
          </div>
          {tab === "mine" && added.length > 0 && (
            <p className="border-b border-line bg-info-soft px-3 py-1.5 text-[11px] text-info">
              The solution includes {added.map((f) => f.replace(/^src\//, "")).join(", ")}, which your project does not have yet. Use this solution adds it.
            </p>
          )}
          <div className="min-h-0 flex-1">{diff && file && <SourceDiff key={`${tab}:${file}`} scope={`solution-${tab}`} original={diff.original} modified={diff.modified} path={file} dark={dark} />}</div>
        </div>
      )}
      {confirmApply && (
        <Modal labelledBy={`${id}-apply`} describedBy={`${id}-apply-body`} onClose={() => setConfirmApply(false)}>
          <h2 id={`${id}-apply`} className="text-lg font-semibold">
            Use this solution?
          </h2>
          <div id={`${id}-apply-body`} className="mt-3 space-y-2 text-sm">
            <p>
              {changedInMine.length
                ? `This puts the solution's version of ${changedInMine.map((f) => f.replace(/^src\//, "")).join(", ")} in your project.`
                : "Your project already matches the solution."}
            </p>
            <p className="text-muted">Your current code is saved as a checkpoint first, so you can restore it from History. Run the scenario afterwards to complete the exercise.</p>
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button data-autofocus onClick={() => setConfirmApply(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={applying || !changedInMine.length} onClick={() => void apply()}>
              {applying ? "Applying…" : "Use this solution"}
            </Button>
          </div>
        </Modal>
      )}
    </section>
  );
}
