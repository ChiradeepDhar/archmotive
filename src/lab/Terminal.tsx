import { useEffect, useRef, useState } from "react";
import { cx } from "@/ui/kit";

export interface TerminalEntry {
  id: number;
  command: string;
  output: string;
  exitCode: number | null;
}

/**
 * The lab terminal. Simulated: commands run against the repository in the browser (see
 * src/engine/lab/shell.ts), never on a machine. ↑/↓ walk the history.
 */
export function Terminal({ entries, busy, onRun, onClear }: { entries: TerminalEntry[]; busy: boolean; onRun: (command: string) => void; onClear: () => void }) {
  const [line, setLine] = useState("");
  const [cursor, setCursor] = useState<number | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const history = entries.map((e) => e.command);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [entries.length, entries[entries.length - 1]?.output]);

  const submit = () => {
    const command = line.trim();
    if (!command || busy) return;
    if (command === "clear") onClear();
    else onRun(command);
    setLine("");
    setCursor(null);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#120f1a] font-mono text-xs text-[#e9e3f5]">
      <div className="min-h-0 flex-1 overflow-auto px-3 py-2" role="log" aria-label="Terminal output" aria-live="polite">
        {!entries.length && <p className="text-[#a497bb]">Simulated terminal: commands run against this repository in your browser. Try npm test, npm run reproduce, grep -n "webhook" src, or help.</p>}
        {entries.map((e) => (
          <div key={e.id} className="mb-2">
            <div>
              <span className="text-[#9dd6b0]">$</span> {e.command}
            </div>
            {e.exitCode === null ? <div className="text-[#a497bb]">running…</div> : <pre className={cx("whitespace-pre-wrap break-words", e.exitCode ? "text-[#ffb4a8]" : "")}>{e.output}</pre>}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form
        className="flex shrink-0 items-center gap-2 border-t border-white/10 px-3 py-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <span aria-hidden="true" className="text-[#9dd6b0]">
          $
        </span>
        <label htmlFor="lab-terminal" className="sr-only">
          Terminal command
        </label>
        <input
          id="lab-terminal"
          value={line}
          onChange={(e) => setLine(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" && history.length) {
              e.preventDefault();
              const i = cursor === null ? history.length - 1 : Math.max(0, cursor - 1);
              setCursor(i);
              setLine(history[i]);
            } else if (e.key === "ArrowDown" && cursor !== null) {
              e.preventDefault();
              const i = cursor + 1;
              setCursor(i >= history.length ? null : i);
              setLine(i >= history.length ? "" : history[i]);
            }
          }}
          disabled={busy}
          autoComplete="off"
          spellCheck={false}
          placeholder={busy ? "Running…" : "npm test"}
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[#6f6385]"
        />
      </form>
    </div>
  );
}
