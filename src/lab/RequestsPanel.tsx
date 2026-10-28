import { useMemo, useState } from "react";
import type { DevResult } from "@/engine/lab/dev";
import type { LabRequest } from "@/engine/lab/types";
import { Badge, Button, Json, cx } from "@/ui/kit";
import { sampleRequests } from "./http";

const time = (ms: number) => new Date(ms).toISOString().slice(11, 23);

/**
 * Sends requests to a running copy of the service (it restarts when the code changes), lets
 * simulated time pass so workers and retries run, and shows what each step did.
 */
export function RequestsPanel({
  files,
  busy,
  result,
  onSend,
  onAdvance,
  onReset,
}: {
  files: Record<string, string>;
  busy: boolean;
  result: DevResult | null;
  onSend: (req: LabRequest) => void;
  onAdvance: (ms: number) => void;
  onReset: () => void;
}) {
  const samples = useMemo(() => sampleRequests(files), [files]);
  const [method, setMethod] = useState("GET");
  const [path, setPath] = useState("/sailings");
  const [body, setBody] = useState("");
  const [bodyError, setBodyError] = useState<string | null>(null);
  const [view, setView] = useState<"response" | "logs" | "changes" | "email" | "tables">("response");

  const send = () => {
    let parsed: unknown = null;
    if (body.trim()) {
      try {
        parsed = JSON.parse(body);
      } catch {
        return setBodyError("The body is not valid JSON.");
      }
    }
    setBodyError(null);
    setView("response");
    onSend({ method, path: path.trim() || "/", body: parsed, headers: parsed === null ? {} : { "content-type": "application/json" } });
  };

  const views = [
    { id: "response" as const, label: "Response" },
    { id: "logs" as const, label: `Logs${result?.logs.length ? ` (${result.logs.length})` : ""}` },
    { id: "changes" as const, label: `Database changes${result?.changes.length ? ` (${result.changes.length})` : ""}` },
    { id: "email" as const, label: `Email${result?.emails.length ? ` (${result.emails.length})` : ""}` },
    { id: "tables" as const, label: "Tables" },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col text-xs">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line p-2">
        <label className="sr-only" htmlFor="lab-sample">
          Sample request
        </label>
        <select
          id="lab-sample"
          className="h-7 max-w-[14rem] rounded border border-line bg-panel-2 px-1"
          value=""
          onChange={(e) => {
            const s = samples[Number(e.target.value)];
            if (!s) return;
            setMethod(s.request.method);
            setPath(s.request.path);
            setBody(s.bodyText);
          }}
        >
          <option value="">Samples…</option>
          {samples.map((s, i) => (
            <option key={i} value={i}>
              {s.title}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="lab-method">
          Method
        </label>
        <select id="lab-method" value={method} onChange={(e) => setMethod(e.target.value)} className="h-7 rounded border border-line bg-panel-2 px-1 font-mono">
          {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <label className="sr-only" htmlFor="lab-path">
          Path
        </label>
        <input id="lab-path" value={path} onChange={(e) => setPath(e.target.value)} className="h-7 min-w-[10rem] flex-1 rounded border border-line bg-panel-2 px-2 font-mono" spellCheck={false} />
        <Button size="sm" variant="primary" onClick={send} disabled={busy}>
          {busy ? "Working…" : "Send"}
        </Button>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
        <Button size="sm" variant="ghost" onClick={() => onAdvance(60_000)} disabled={busy} title="Let a minute of simulated time pass: workers, retries and the email outbox run">
          +1 min
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onAdvance(16 * 60_000)} disabled={busy} title="Let 16 minutes pass: long enough for an unpaid hold to expire">
          +16 min
        </Button>
        <Button size="sm" variant="ghost" onClick={onReset} disabled={busy} title="Start the service again with an empty database">
          Restart
        </Button>
      </div>
      {(method === "POST" || method === "PUT" || method === "PATCH") && (
        <div className="border-b border-line p-2">
          <label htmlFor="lab-body" className="mb-1 block text-muted">
            JSON body
          </label>
          <textarea id="lab-body" value={body} onChange={(e) => setBody(e.target.value)} rows={3} spellCheck={false} className="w-full rounded border border-line bg-panel-2 p-2 font-mono" />
          {bodyError && <p className="text-bad">{bodyError}</p>}
        </div>
      )}
      <div className="flex items-center gap-1 border-b border-line px-2 py-1" role="tablist" aria-label="What the request did">
        {views.map((v) => (
          <button key={v.id} role="tab" aria-selected={view === v.id} onClick={() => setView(v.id)} className={cx("rounded px-2 py-0.5", view === v.id ? "bg-panel-2 text-ink" : "text-muted hover:text-ink")}>
            {v.label}
          </button>
        ))}
        {result && <span className="ml-auto text-[11px] text-muted">service clock {time(result.clock)}{result.started ? " · just (re)started" : ""}</span>}
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2" role="tabpanel">
        {!result && <p className="text-muted">Send a request to start the service. It keeps running between requests, like a local dev server, and restarts when you change the code.</p>}
        {result?.error && <p className="mb-2 rounded bg-bad-soft p-2 text-bad">{result.error}</p>}
        {result && view === "response" && result.response && (
          <div>
            <Badge tone={result.response.status < 300 ? "ok" : result.response.status < 500 ? "warn" : "bad"}>{result.response.status}</Badge>
            <Json value={result.response.body} className="mt-2 max-h-80" />
          </div>
        )}
        {result && view === "logs" && (result.logs.length ? <pre className="whitespace-pre-wrap font-mono">{result.logs.map((l) => `${time(l.at)} ${l.level.padEnd(5)} ${l.text}`).join("\n")}</pre> : <p className="text-muted">No log lines.</p>)}
        {result && view === "changes" && (result.changes.length ? (
          <ul className="space-y-2">
            {result.changes.map((c, i) => (
              <li key={i}>
                <div className="font-mono">
                  {time(c.at)} {c.table}/{c.id} {c.before === null ? "inserted" : c.after === null ? "deleted" : "updated"}
                </div>
                <div className="mt-1 grid gap-1 md:grid-cols-2">
                  <Json value={c.before} className="max-h-32" />
                  <Json value={c.after} className="max-h-32" />
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-muted">No database changes.</p>)}
        {result && view === "email" && (result.emails.length ? <Json value={result.emails} className="max-h-80" /> : <p className="text-muted">No email sent.</p>)}
        {result && view === "tables" && (result.tables?.length ? result.tables.map((t) => (
          <details key={t.name} className="mb-1">
            <summary className="cursor-pointer font-mono">{t.name} ({t.rows.length})</summary>
            <Json value={t.rows} className="mt-1 max-h-64" />
          </details>
        )) : <p className="text-muted">No tables yet.</p>)}
      </div>
    </div>
  );
}
