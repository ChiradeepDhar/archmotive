import type { TestRun } from "@/engine/lab/types";
import { Button, StatusIcon } from "@/ui/kit";

/** The latest test run, per file and per test, with what it means. A failure links to its line. */
export function TestsPanel({ run, notes, busy, onRun, onOpen }: { run: TestRun | null; notes: string[]; busy: boolean; onRun: () => void; onOpen: (path: string, line: number) => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col text-xs">
      <div className="flex items-center gap-2 border-b border-line p-2">
        <Button size="sm" variant="primary" onClick={onRun} disabled={busy}>
          {busy ? "Running…" : "Run all tests"}
        </Button>
        {run && (
          <span className="text-muted">
            {run.failed ? `${run.failed} failed · ` : ""}
            {run.passed} passed{run.skipped ? ` · ${run.skipped} skipped` : ""} · {run.files.length} file{run.files.length === 1 ? "" : "s"} · {run.wallMs} ms
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {!run && <p className="text-muted">Run the tests here or with npm test in the terminal. Test files are the ones ending in .test.ts or .test.js, including the ones you add.</p>}
        {notes.map((n) => (
          <p key={n} className="mb-2 rounded border border-line bg-panel-2 p-2 text-ink/85">
            {n}
          </p>
        ))}
        {run?.files.map((f) => (
          <div key={f.file} className="mb-2">
            <div className="flex items-center gap-1.5 font-mono font-semibold">
              <StatusIcon status={f.status === "passed" ? "passed" : "failed"} />
              {f.file}
            </div>
            {f.error && (
              <button type="button" className="ml-5 block text-left text-bad hover:underline" onClick={() => f.error?.at && onOpen(f.error.at, f.error.line ?? 1)}>
                {f.error.name}: {f.error.message}
                {f.error.at ? ` (${f.error.at}${f.error.line ? `:${f.error.line}` : ""})` : ""}
              </button>
            )}
            <ul className="ml-5">
              {f.tests.map((t, i) => (
                <li key={i} className="py-0.5">
                  <span className="inline-flex items-center gap-1.5">
                    <StatusIcon status={t.status === "passed" ? "passed" : t.status === "failed" ? "failed" : "idle"} />
                    {t.name}
                  </span>
                  {t.error && (
                    <button type="button" className="ml-5 block text-left text-bad hover:underline" onClick={() => t.error?.at && onOpen(t.error.at, t.error.line ?? 1)}>
                      {t.error.message}
                      {t.error.at ? ` (${t.error.at}${t.error.line ? `:${t.error.line}` : ""})` : ""}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
