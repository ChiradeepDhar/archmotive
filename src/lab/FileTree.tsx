import { useMemo, useState } from "react";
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

/** The repository's files as a tree. Folders start open to one level; changed files are marked. */
export function FileTree({ paths, active, changed, onOpen }: { paths: string[]; active: string | null; changed: Set<string>; onOpen: (path: string) => void }) {
  const tree = useMemo(() => build(paths), [paths]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(tree.dirs.map((d) => d.path)));
  const toggle = (path: string) => setOpen((s) => (s.has(path) ? new Set([...s].filter((x) => x !== path)) : new Set([...s, path])));
  const dirChanged = (d: Dir): boolean => d.files.some((f) => changed.has(f)) || d.dirs.some(dirChanged);

  const render = (d: Dir, depth: number) => (
    <ul role={depth ? "group" : "tree"} aria-label={depth ? undefined : "Repository files"}>
      {d.dirs.map((sub) => (
        <li key={sub.path} role="treeitem" aria-expanded={open.has(sub.path)}>
          <button type="button" onClick={() => toggle(sub.path)} className="flex w-full items-center gap-1 rounded px-1.5 py-0.5 text-left text-xs text-muted hover:bg-panel-2 hover:text-ink" style={{ paddingLeft: 6 + depth * 12 }}>
            <span aria-hidden="true" className="w-3">
              {open.has(sub.path) ? "▾" : "▸"}
            </span>
            {sub.name}/{dirChanged(sub) && <span className="ml-auto text-accent" aria-label=" (contains changes)">•</span>}
          </button>
          {open.has(sub.path) && render(sub, depth + 1)}
        </li>
      ))}
      {d.files.map((f) => (
        <li key={f} role="treeitem" aria-selected={f === active}>
          <button
            type="button"
            onClick={() => onOpen(f)}
            className={cx("flex w-full items-center gap-1 rounded px-1.5 py-0.5 text-left font-mono text-xs", f === active ? "bg-accent-soft text-ink" : "text-ink/85 hover:bg-panel-2")}
            style={{ paddingLeft: 18 + depth * 12 }}
          >
            <span className="truncate">{f.slice(f.lastIndexOf("/") + 1)}</span>
            {changed.has(f) && (
              <span className="ml-auto text-accent" aria-label=" (changed)">
                •
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );

  return <nav className="py-1">{render(tree, 0)}</nav>;
}
