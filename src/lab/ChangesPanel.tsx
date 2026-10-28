import { useMemo, useState } from "react";
import { changedFiles, unifiedDiff } from "@/engine/lab/patch";
import { Button, cx } from "@/ui/kit";
import { SourceDiff } from "@/workspace/CodeEditor";

/** What you changed since the incident started: per file, or as the patch that will be submitted. */
export function ChangesPanel({ starting, files, dark, onRevert }: { starting: Record<string, string>; files: Record<string, string>; dark: boolean; onRevert: (path: string) => void }) {
  const changes = useMemo(() => changedFiles(starting, files), [starting, files]);
  const [picked, setPicked] = useState<string | "patch" | null>(null);
  const current = picked && (picked === "patch" || changes.some((c) => c.path === picked)) ? picked : (changes[0]?.path ?? null);

  if (!changes.length) return <p className="p-3 text-xs text-muted">No changes yet. Edit files and they appear here, ready to submit as a patch.</p>;
  return (
    <div className="flex h-full min-h-0 text-xs">
      <ul className="w-56 shrink-0 overflow-auto border-r border-line p-1">
        {changes.map((c) => (
          <li key={c.path}>
            <button type="button" onClick={() => setPicked(c.path)} className={cx("flex w-full items-center gap-1 rounded px-2 py-1 text-left font-mono", current === c.path ? "bg-panel-2 text-ink" : "text-muted hover:text-ink")}>
              <span className={cx("truncate", c.kind === "deleted" && "line-through")}>{c.path}</span>
              {c.kind !== "modified" && <span className="shrink-0 rounded bg-panel-2 px-1 text-[10px] text-muted">{c.kind === "added" ? "new" : "deleted"}</span>}
              <span className="ml-auto shrink-0">
                <span className="text-ok">+{c.added}</span> <span className="text-bad">−{c.removed}</span>
              </span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" onClick={() => setPicked("patch")} className={cx("mt-1 w-full rounded px-2 py-1 text-left", current === "patch" ? "bg-panel-2 text-ink" : "text-muted hover:text-ink")}>
            Whole patch
          </button>
        </li>
      </ul>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {current === "patch" ? (
          <pre className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11px]">{unifiedDiff(starting, files)}</pre>
        ) : current ? (
          <>
            <div className="flex items-center gap-2 border-b border-line px-2 py-1">
              <span className="font-mono">{current}</span>
              <span className="text-muted">starting code ← → yours</span>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => onRevert(current)}>
                {starting[current] === undefined ? "Delete this new file" : files[current] === undefined ? "Restore this file" : "Revert this file"}
              </Button>
            </div>
            <div className="min-h-0 flex-1">
              <SourceDiff key={current} scope="lab-changes" original={starting[current] ?? ""} modified={files[current] ?? ""} path={current} dark={dark} />
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
