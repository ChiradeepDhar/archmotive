import { useEffect, useMemo, useState } from "react";
import { cx } from "@/ui/kit";

interface Dir {
  name: string;
  path: string;
  dirs: Dir[];
  files: string[];
}

function build(paths: string[]): Dir {
  const root: Dir = { name: "", path: "", dirs: [], files: [] };
  for (const p of [...paths].sort()) {
    const parts = p.split("/");
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const path = parts.slice(0, i + 1).join("/");
      let next = node.dirs.find((d) => d.path === path);
      if (!next) node.dirs.push((next = { name: parts[i], path, dirs: [], files: [] }));
      node = next;
    }
    node.files.push(p);
  }
  return root;
}

const Trash = () => (
  <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <path d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.7 9.5h6.6L12 4M6.75 6.5v4.5M9.25 6.5v4.5" />
  </svg>
);

const action = "rounded px-1 py-0.5 text-muted hover:bg-panel hover:text-ink focus-visible:opacity-100";

/**
 * The repository's files as a tree. Folders start open to one level, and the folders of the open
 * file open with it; changed files are marked. Hovering a row shows its actions: a new file in a
 * folder, and deleting a file or a folder (files in `keep` can't be deleted).
 */
export function FileTree({
  paths,
  active,
  changed,
  keep,
  onOpen,
  onNewFile,
  onDelete,
}: {
  paths: string[];
  active: string | null;
  changed: Set<string>;
  keep?: Set<string>;
  onOpen: (path: string) => void;
  onNewFile?: (dir: string) => void;
  onDelete?: (path: string, folder: boolean) => void;
}) {
  const tree = useMemo(() => build(paths), [paths]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(tree.dirs.map((d) => d.path)));
  const toggle = (path: string) => setOpen((s) => (s.has(path) ? new Set([...s].filter((x) => x !== path)) : new Set([...s, path])));
  const dirChanged = (d: Dir): boolean => d.files.some((f) => changed.has(f)) || d.dirs.some(dirChanged);

  useEffect(() => {
    if (!active) return;
    const parents = active.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"));
    setOpen((s) => (parents.every((p) => s.has(p)) ? s : new Set([...s, ...parents])));
  }, [active]);

  const render = (d: Dir, depth: number) => (
    <ul role={depth ? "group" : "tree"} aria-label={depth ? undefined : "Repository files"}>
      {d.dirs.map((sub) => (
        <li key={sub.path} role="treeitem" aria-expanded={open.has(sub.path)}>
          <div className="group flex items-center rounded hover:bg-panel-2">
            <button type="button" onClick={() => toggle(sub.path)} className="flex min-w-0 flex-1 items-center gap-1 px-1.5 py-0.5 text-left text-xs text-muted hover:text-ink" style={{ paddingLeft: 6 + depth * 12 }}>
              <span aria-hidden="true" className="w-3">
                {open.has(sub.path) ? "▾" : "▸"}
              </span>
              <span className="truncate">{sub.name}/</span>
              {dirChanged(sub) && <span className="ml-auto text-accent" aria-label=" (contains changes)">•</span>}
            </button>
            <span className="flex shrink-0 items-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
              {onNewFile && (
                <button type="button" className={cx(action, "text-xs leading-none")} title={`New file in ${sub.path}/`} aria-label={`New file in ${sub.path}`} onClick={() => onNewFile(sub.path)}>
                  +
                </button>
              )}
              {onDelete && (
                <button type="button" className={action} title={`Delete ${sub.path}/`} aria-label={`Delete the folder ${sub.path}`} onClick={() => onDelete(sub.path, true)}>
                  <Trash />
                </button>
              )}
            </span>
          </div>
          {open.has(sub.path) && render(sub, depth + 1)}
        </li>
      ))}
      {d.files.map((f) => (
        <li key={f} role="treeitem" aria-selected={f === active}>
          <div className={cx("group flex items-center rounded", f === active ? "bg-accent-soft" : "hover:bg-panel-2")}>
            <button type="button" onClick={() => onOpen(f)} className={cx("flex min-w-0 flex-1 items-center gap-1 px-1.5 py-0.5 text-left font-mono text-xs", f === active ? "text-ink" : "text-ink/85")} style={{ paddingLeft: 18 + depth * 12 }}>
              <span className="truncate">{f.slice(f.lastIndexOf("/") + 1)}</span>
              {changed.has(f) && (
                <span className="ml-auto text-accent" aria-label=" (changed)">
                  •
                </span>
              )}
            </button>
            {onDelete && !keep?.has(f) && (
              <span className="flex shrink-0 items-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                <button type="button" className={action} title={`Delete ${f}`} aria-label={`Delete ${f}`} onClick={() => onDelete(f, false)}>
                  <Trash />
                </button>
              </span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );

  return <nav className="py-1">{render(tree, 0)}</nav>;
}
