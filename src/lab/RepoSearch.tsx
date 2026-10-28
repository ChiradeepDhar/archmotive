import { useMemo, useState } from "react";
import { cx } from "@/ui/kit";

const MAX_HITS = 300;

/** Searches every file in the repository, like an editor's "Find in files". */
export function RepoSearch({ files, onOpen }: { files: Record<string, string>; onOpen: (path: string, line: number) => void }) {
  const [query, setQuery] = useState("");
  const [regex, setRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);

  const result = useMemo(() => {
    if (!query.trim()) return { groups: [] as { path: string; hits: { line: number; text: string }[] }[], total: 0, error: null as string | null };
    let test: (s: string) => boolean;
    try {
      const re = regex ? new RegExp(query, caseSensitive ? "" : "i") : null;
      const needle = caseSensitive ? query : query.toLowerCase();
      test = re ? (s) => re.test(s) : (s) => (caseSensitive ? s : s.toLowerCase()).includes(needle);
    } catch {
      return { groups: [], total: 0, error: "That is not a valid regular expression." };
    }
    const groups: { path: string; hits: { line: number; text: string }[] }[] = [];
    let total = 0;
    for (const path of Object.keys(files).sort()) {
      const hits: { line: number; text: string }[] = [];
      files[path].split("\n").forEach((text, i) => {
        if (total < MAX_HITS && test(text)) {
          hits.push({ line: i + 1, text: text.trim().slice(0, 160) });
          total++;
        }
      });
      if (hits.length) groups.push({ path, hits });
    }
    return { groups, total, error: null };
  }, [files, query, regex, caseSensitive]);

  const toggle = (on: boolean, set: (v: boolean) => void, label: string, text: string) => (
    <button type="button" aria-pressed={on} title={label} onClick={() => set(!on)} className={cx("rounded border px-1.5 py-0.5 font-mono text-[11px]", on ? "border-accent bg-accent-soft text-ink" : "border-line text-muted")}>
      {text}
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 p-2">
        <label className="sr-only" htmlFor="lab-search">
          Search the repository
        </label>
        <input id="lab-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search files" className="h-7 min-w-0 flex-1 rounded border border-line bg-panel-2 px-2 text-xs" />
        {toggle(caseSensitive, setCaseSensitive, "Match case", "Aa")}
        {toggle(regex, setRegex, "Regular expression", ".*")}
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-1 pb-2 text-xs" aria-live="polite">
        {result.error && <p className="px-2 text-bad">{result.error}</p>}
        {query && !result.error && <p className="px-2 pb-1 text-muted">{result.total >= MAX_HITS ? `First ${MAX_HITS} matches` : `${result.total} match${result.total === 1 ? "" : "es"} in ${result.groups.length} file${result.groups.length === 1 ? "" : "s"}`}</p>}
        {result.groups.map((g) => (
          <div key={g.path} className="mb-1">
            <div className="truncate px-2 font-mono text-[11px] font-semibold">{g.path}</div>
            {g.hits.map((h) => (
              <button key={h.line} type="button" onClick={() => onOpen(g.path, h.line)} className="flex w-full gap-2 rounded px-2 py-0.5 text-left hover:bg-panel-2">
                <span className="w-7 shrink-0 text-right font-mono text-muted">{h.line}</span>
                <span className="truncate font-mono">{h.text}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
