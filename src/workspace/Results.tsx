import { useEffect, useMemo, useRef, useState } from "react";
import type { CheckOutcome, GradeResult } from "@/engine/grade";
import type { VisualMetric } from "@/engine/judge";
import { compact } from "@/engine/scenario";
import type { BuiltScenario, Effect, RunTrace, StepRecord } from "@/engine/types";
import { useContent } from "@/app/ContentContext";
import { Badge, Button, Json, StatusIcon, Tabs, cx, type Tone } from "@/ui/kit";
import { SystemReplay } from "./replay/SystemReplay";

export type ResultTab = "system" | "checks" | "timeline" | "state" | "logs";

const clock = (ms: number, start: number) => {
  const s = Math.max(0, Math.round((ms - start) / 1000));
  return `+${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

const STATUS_TONE: Record<StepRecord["status"], Tone> = {
  ok: "neutral",
  threw: "bad",
  nack: "warn",
  invalid: "bad",
  advanced: "neutral",
  limit: "bad",
};
const STATUS_LABEL: Record<StepRecord["status"], string> = {
  ok: "returned",
  threw: "threw",
  nack: "asked for retry",
  invalid: "invalid response",
  advanced: "time passes",
  limit: "stopped",
};

function EffectChip({ e }: { e: Effect }) {
  const what =
    e.kind === "email" ? `email ${String(e.data.template ?? "")}` : e.kind === "ledger" ? `ledger ${String(e.data.amountCents ?? "")}` : `refund ${String(e.data.amountCents ?? "")}`;
  const tone: Tone = e.status === "failed" ? "bad" : e.status === "deduped" ? "neutral" : "info";
  return (
    <Badge tone={tone} className="font-mono">
      {e.status === "failed" ? "✗ " : e.status === "deduped" ? "≡ " : "→ "}
      {what}
      {e.data.reservationId ? ` · ${String(e.data.reservationId)}` : ""}
      {e.status === "deduped" ? " (duplicate key, not sent)" : ""}
    </Badge>
  );
}

function StepRow({ rec, start, highlighted, onSelect }: { rec: StepRecord; start: number; highlighted: boolean; onSelect: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (highlighted) {
      setOpen(true);
      ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [highlighted]);
  const summary =
    rec.status === "ok" || rec.status === "nack"
      ? compact(rec.value, 90)
      : rec.status === "threw"
        ? `${rec.error?.name}: ${rec.error?.message}`
        : rec.status === "invalid"
          ? rec.contractNote ?? rec.error?.message
          : "";
  return (
    <li ref={ref} className={cx("border-b border-line/70", highlighted && "bg-accent-soft/60")}>
      <button
        className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-panel-2"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          onSelect();
        }}
      >
        <span className="w-7 shrink-0 pt-0.5 text-right font-mono text-[11px] text-muted">#{rec.seq}</span>
        <span className="w-12 shrink-0 pt-0.5 font-mono text-[11px] text-muted">{clock(rec.at, start)}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5 text-[13px]">
            <span className="font-medium text-ink">{rec.label}</span>
            {rec.attempt > 1 && <Badge tone="warn">attempt {rec.attempt}</Badge>}
            {rec.probe && <Badge>read-back</Badge>}
            {rec.actor && <span className="text-[11px] text-muted">{rec.actor}</span>}
          </span>
          {rec.kind !== "advance" && (
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-mono text-muted">{rec.handler}</span>
              <Badge tone={STATUS_TONE[rec.status]}>{STATUS_LABEL[rec.status]}</Badge>
              <span className="min-w-0 truncate font-mono text-muted">{summary}</span>
            </span>
          )}
          {(rec.effects.length > 0 || rec.faultsInjected.length > 0 || rec.redelivery) && (
            <span className="mt-1 flex flex-wrap gap-1">
              {rec.faultsInjected.map((f, i) => (
                <Badge key={`f${i}`} tone="warn">
                  fault: {f}
                </Badge>
              ))}
              {rec.effects.map((e) => (
                <EffectChip key={e.seq} e={e} />
              ))}
              {rec.redelivery === "scheduled" && <Badge tone="warn">provider will redeliver</Badge>}
              {rec.redelivery === "exhausted" && <Badge tone="bad">retries exhausted</Badge>}
            </span>
          )}
        </span>
        <span className="shrink-0 text-[11px] text-muted">
          {rec.ops.dbReads + rec.ops.dbWrites > 0 && `${rec.ops.dbReads}r/${rec.ops.dbWrites}w`}
          {rec.ops.cacheHits + rec.ops.cacheMisses > 0 && ` · cache ${rec.ops.cacheHits}/${rec.ops.cacheHits + rec.ops.cacheMisses}`}
        </span>
      </button>
      {open && rec.kind !== "advance" && (
        <div className="grid gap-2 px-3 pb-3 pl-[5.5rem] text-xs md:grid-cols-2">
          <div>
            <div className="mb-1 text-[11px] font-medium text-muted">Input</div>
            <Json value={rec.input} />
          </div>
          <div>
            <div className="mb-1 text-[11px] font-medium text-muted">{rec.status === "threw" ? "Error" : "Response"}</div>
            <Json value={rec.status === "threw" ? rec.error : rec.value} />
          </div>
          {rec.dbChanges.length > 0 && (
            <div className="md:col-span-2">
              <div className="mb-1 text-[11px] font-medium text-muted">Database changes</div>
              <ul className="space-y-1">
                {rec.dbChanges.map((c, i) => (
                  <li key={i} className={cx("font-mono text-[11px]", c.rolledBack && "line-through opacity-60")}>
                    {c.table}/{c.id}: {c.before === null ? "created" : c.after === null ? "deleted" : "updated"} {compact(c.after, 160)}
                    {c.rolledBack && " (rolled back)"}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {rec.cacheOps.length > 0 && (
            <div className="md:col-span-2 font-mono text-[11px] text-muted">
              cache: {rec.cacheOps.map((o) => `${o.op} ${o.key}${o.op === "get" ? (o.hit ? " (hit)" : " (miss)") : ""}`).join(" · ")}
            </div>
          )}
          {rec.logs.length > 0 && (
            <div className="md:col-span-2">
              <div className="mb-1 text-[11px] font-medium text-muted">Logs</div>
              <Json value={rec.logs.map((l) => `[${l.level}] ${l.text}`).join("\n")} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function CheckCard({ c, onEvidence, onReplay }: { c: CheckOutcome; onEvidence: (seq: number) => void; onReplay: (seq: number) => void }) {
  const { conceptTitle } = useContent();
  const [open, setOpen] = useState(c.status === "failed");
  useEffect(() => setOpen(c.status === "failed"), [c.status]);
  return (
    <li className="border-b border-line/70 px-3 py-2.5">
      <button className="flex w-full items-start gap-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="pt-0.5">
          <StatusIcon status={c.status} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium">{c.title}</span>
          <span className="block text-xs text-muted">{c.summary}</span>
        </span>
        <span className="hidden shrink-0 gap-1 sm:flex">
          {c.concepts.map((k) => (
            <Badge key={k}>{conceptTitle(k)}</Badge>
          ))}
        </span>
      </button>
      {open && (
        <div className="mt-2 space-y-2 pl-6 text-xs">
          <p>
            <span className="font-medium">Rule. </span>
            {c.rule}
          </p>
          {c.evidence.length > 0 && (
            <div>
              <div className="font-medium">Evidence</div>
              <ul className="mt-1 space-y-1">
                {c.evidence.map((e, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-1.5">
                    {e.seqs.map((s) => (
                      <button key={s} onClick={() => onEvidence(s)} className="font-mono text-[11px] text-accent underline" aria-label={`Show step ${s} in the timeline`}>
                        #{s}
                      </button>
                    ))}
                    <span>{e.detail}</span>
                    {e.seqs.length > 0 && (
                      <button onClick={() => onReplay(e.seqs[0])} className="text-[11px] text-accent underline" aria-label={`Replay step ${e.seqs[0]} in the system view`}>
                        ▶ replay
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {c.status !== "passed" && (
            <div className="rounded-md bg-panel-2 p-2.5">
              <div className="font-medium">Why it matters</div>
              <p className="mt-0.5 text-muted">{c.explanation.why}</p>
              <div className="mt-2 font-medium">Where to look</div>
              <ul className="mt-0.5 list-disc pl-4 text-muted">
                {c.explanation.investigate.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function RunStatusPanel({ trace, result }: { trace: RunTrace; result: GradeResult }) {
  if (trace.status === "completed") return null;
  return (
    <div className="m-3 rounded-md border border-bad/40 bg-bad-soft p-3 text-xs text-bad" role="alert">
      <div className="font-medium">{result.headline}</div>
      {trace.diagnostics.map((d, i) => (
        <div key={i} className="mt-1 font-mono">
          {d.file}
          {d.line ? `:${d.line}${d.column ? `:${d.column}` : ""}` : ""} — {d.message}
        </div>
      ))}
      {trace.contractErrors.map((e, i) => (
        <div key={i} className="mt-1">
          {e}
        </div>
      ))}
      {trace.loadError && (
        <div className="mt-1 font-mono">
          {trace.loadError.file}: {trace.loadError.name}: {trace.loadError.message}
        </div>
      )}
      {trace.limit && <div className="mt-1">{trace.limit.message}</div>}
      {trace.runnerError && <div className="mt-1 font-mono">{trace.runnerError}</div>}
    </div>
  );
}

export function Results({
  trace,
  result,
  tab,
  onTab,
  coverage,
  limitations,
  built,
  metrics,
  onOpenFile,
}: {
  trace: RunTrace;
  result: GradeResult;
  tab: ResultTab;
  onTab: (t: ResultTab) => void;
  coverage: string[];
  limitations: string[];
  built?: BuiltScenario | null;
  metrics?: VisualMetric[] | null;
  onOpenFile?: (path: string) => void;
}) {
  const [focusSeq, setFocusSeq] = useState<number | null>(null);
  const [replayAt, setReplayAt] = useState<number | undefined>();
  const replayStep = (seq: number) => {
    setReplayAt(Math.max(0, trace.steps.findIndex((r) => r.seq === seq)));
    onTab("system");
  };
  const start = trace.steps[0]?.at ?? 0;
  const logs = useMemo(() => trace.steps.flatMap((r) => r.logs.map((l) => ({ ...l, seq: r.seq }))), [trace]);
  const failedFirst = useMemo(() => [...result.checks].sort((a, b) => Number(a.status === "passed") - Number(b.status === "passed")), [result]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-3 py-1.5">
        <Tabs
          label="Run results"
          value={tab}
          onChange={onTab}
          tabs={[
            { id: "system", label: "System replay" },
            { id: "checks", label: `Checks ${result.passed}/${result.total}` },
            { id: "timeline", label: `Timeline (${trace.steps.length})` },
            { id: "state", label: "State" },
            { id: "logs", label: `Logs${logs.length ? ` (${logs.length})` : ""}` },
          ]}
        />
        <span className="ml-auto text-[11px] text-muted">
          seed {trace.seed} · scenario v{trace.scenarioVersion} · {trace.runnerVersion}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto" role="tabpanel">
        <RunStatusPanel trace={trace} result={result} />
        {tab === "system" && (
          <SystemReplay
            key={`${trace.seed}:${trace.steps.length}:${result.passed}`}
            trace={trace}
            result={result}
            metrics={metrics}
            built={built}
            initialIndex={replayAt}
            onOpenFile={onOpenFile}
            onShowStep={(seq) => (setFocusSeq(seq), onTab("timeline"))}
          />
        )}
        {tab === "checks" && (
          <>
            {result.verdict === "failed" && trace.steps.length > 0 && (
              <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-xs">
                <span className="text-muted">See it happen:</span>
                <Button size="sm" variant="primary" onClick={() => (setReplayAt(undefined), onTab("system"))}>
                  ▶ Replay where it broke
                </Button>
              </div>
            )}
            <ul>
              {failedFirst.map((c) => (
                <CheckCard
                  key={c.id}
                  c={c}
                  onEvidence={(s) => {
                    setFocusSeq(s);
                    onTab("timeline");
                  }}
                  onReplay={replayStep}
                />
              ))}
            </ul>
            {result.runtimeIssues.length > 0 && (
              <div className="m-3 rounded-md border border-line p-2.5 text-xs">
                <div className="font-medium">Runtime exceptions (separate from business results)</div>
                <ul className="mt-1 space-y-1">
                  {result.runtimeIssues.map((r) => (
                    <li key={r.seq}>
                      <button className="font-mono text-accent underline" onClick={() => (setFocusSeq(r.seq), onTab("timeline"))}>
                        #{r.seq}
                      </button>{" "}
                      {r.label}: {r.detail}
                      {r.requestedRetry && <span className="text-muted"> (an event handler throwing asks the provider to redeliver)</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <details className="m-3 text-xs text-muted">
              <summary className="cursor-pointer">What this scenario covers, and what it cannot tell you</summary>
              <ul className="mt-2 list-disc pl-4">
                {coverage.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
              <ul className="mt-2 list-disc pl-4">
                {limitations.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </details>
          </>
        )}
        {tab === "timeline" && (
          <ol aria-label="Event timeline">
            {trace.steps.map((r) => (
              <StepRow key={r.seq} rec={r} start={start} highlighted={focusSeq === r.seq} onSelect={() => setFocusSeq(r.seq)} />
            ))}
            {trace.steps.length === 0 && <li className="p-4 text-xs text-muted">No steps ran.</li>}
          </ol>
        )}
        {tab === "state" && (
          <div className="space-y-3 p-3">
            <p className="text-xs text-muted">Simulated database at the end of the run. Effects sent to external services are listed separately.</p>
            {Object.entries(trace.finalState).map(([table, rows]) => (
              <details key={table} open={table !== "slots"}>
                <summary className="cursor-pointer text-xs font-medium">
                  {table} <span className="text-muted">({Object.keys(rows).length})</span>
                </summary>
                <Json value={rows} className="mt-1 max-h-72" />
              </details>
            ))}
            <details open>
              <summary className="cursor-pointer text-xs font-medium">External effects ({trace.effects.length})</summary>
              <div className="mt-1 flex flex-wrap gap-1">
                {trace.effects.map((e) => (
                  <EffectChip key={e.seq} e={e} />
                ))}
              </div>
            </details>
          </div>
        )}
        {tab === "logs" && (
          <div className="p-3">
            {logs.length === 0 && <p className="text-xs text-muted">Nothing was logged. Use ctx.log(...) or console.log(...).</p>}
            <ul className="space-y-0.5 font-mono text-[11px]">
              {logs.map((l, i) => (
                <li key={i} className={cx(l.level === "error" && "text-bad", l.level === "warn" && "text-warn")}>
                  <button className="text-muted underline" onClick={() => (setFocusSeq(l.seq), onTab("timeline"))}>
                    #{l.seq}
                  </button>{" "}
                  {l.text}
                </li>
              ))}
            </ul>
            {trace.logsTruncated && <p className="mt-2 text-xs text-warn">Log output was truncated at the run limit.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
