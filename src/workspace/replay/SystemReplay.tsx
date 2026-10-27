import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import type { GradeResult } from "@/engine/grade";
import type { VisualMetric } from "@/engine/judge";
import type { BuiltScenario, RunTrace } from "@/engine/types";
import { Badge, Button, Json, cx, type Tone } from "@/ui/kit";
import { buildReplay, stateAt, type NodeId, type Outcome, type ReplayFrame } from "./frames";

const NODE_LABEL: Record<NodeId, string> = {
  clients: "Customers & apps",
  provider: "Payment provider",
  clock: "Clock",
  service: "Your service",
  db: "Database",
  cache: "Cache",
  email: "Email",
  ledger: "Ledger",
  refund: "Refunds",
};

const OUTCOME: Record<Outcome, { label: string; tone: Tone; color: string }> = {
  ok: { label: "answered", tone: "ok", color: "var(--color-ok)" },
  rejected: { label: "rejected", tone: "warn", color: "var(--color-warn)" },
  error: { label: "error", tone: "bad", color: "var(--color-bad)" },
  retry: { label: "asked to redeliver", tone: "warn", color: "var(--color-warn)" },
  time: { label: "time passes", tone: "neutral", color: "var(--color-muted)" },
};

const SOURCES: NodeId[] = ["clients", "provider", "clock"];
const TARGETS: NodeId[] = ["db", "cache", "email", "ledger", "refund"];
const W = 720;
const H = 300;
const BOX = { w: 150, h: 54 };
const SERVICE = { x: 360, y: 150, w: 176, h: 92 };

const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `+${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
const column = (ids: NodeId[], x: number) =>
  new Map(ids.map((id, i) => [id, { x, y: ids.length === 1 ? H / 2 : 46 + (i * (H - 92)) / (ids.length - 1) }]));
const curve = (x1: number, y1: number, x2: number, y2: number) => `M ${x1} ${y1} C ${x1 + 70} ${y1}, ${x2 - 70} ${y2}, ${x2} ${y2}`;

function touched(f: ReplayFrame, id: NodeId): boolean {
  if (id === f.source || id === "service") return true;
  if (id === "db") return f.dbReads > 0 || f.dbWrites.length > 0;
  if (id === "cache") return f.cache.hits + f.cache.misses + f.cache.sets + f.cache.deletes > 0;
  return f.effects.some((e) => e.kind === id);
}

function detail(f: ReplayFrame, id: NodeId): string {
  switch (id) {
    case "db": {
      const w = f.dbWrites.filter((x) => !x.rolledBack).length;
      return [w && `${w} write${w > 1 ? "s" : ""}`, f.dbReads && `${f.dbReads} read${f.dbReads > 1 ? "s" : ""}`].filter(Boolean).join(" · ") || "idle";
    }
    case "cache":
      return [f.cache.hits && `${f.cache.hits} hit`, f.cache.misses && `${f.cache.misses} miss`, f.cache.sets && `${f.cache.sets} set`, f.cache.deletes && `${f.cache.deletes} cleared`].filter(Boolean).join(" · ") || "idle";
    case "email":
    case "ledger":
    case "refund":
      return `${f.delivered[id]} sent so far`;
    case "clients":
    case "provider":
      return id === f.source ? (f.actor ?? (id === "provider" ? "delivers an event" : "sends a request")) : "";
    default:
      return "";
  }
}

export function caption(f: ReplayFrame, total: number): string {
  const writes = f.dbWrites.filter((w) => !w.rolledBack).map((w) => `${w.op} ${w.table}/${w.id}`);
  const sent = f.effects.map((e) => `${e.label} ${e.status}`);
  return [
    `Step ${f.index + 1} of ${total}: ${f.label}.`,
    f.handler ? `${f.handler}() ${OUTCOME[f.outcome].label}: ${f.response}.` : "",
    writes.length ? `Database: ${writes.join(", ")}.` : "",
    sent.length ? `Effects: ${sent.join(", ")}.` : "",
    f.failing.length ? `Failed check here: ${f.failing.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function Diagram({ frame, nodes, total }: { frame: ReplayFrame; nodes: NodeId[]; total: number }) {
  const sources = column(nodes.filter((n) => SOURCES.includes(n)), 90);
  const targets = column(nodes.filter((n) => TARGETS.includes(n)), W - 90);
  const out = OUTCOME[frame.outcome];
  const failing = frame.failing.length > 0 || frame.outcome === "error";
  const inbound = sources.get(frame.source);
  const inPath = inbound && curve(inbound.x + BOX.w / 2, inbound.y, SERVICE.x - SERVICE.w / 2, SERVICE.y);

  const box = (id: NodeId, p: { x: number; y: number }) => {
    const active = touched(frame, id);
    return (
      <g key={id} transform={`translate(${p.x - BOX.w / 2} ${p.y - BOX.h / 2})`}>
        <rect width={BOX.w} height={BOX.h} rx={10} fill={active ? "var(--color-accent-soft)" : "var(--color-panel)"} stroke={active ? "var(--color-accent)" : "var(--color-line)"} strokeWidth={active ? 2 : 1} />
        <text x={BOX.w / 2} y={22} textAnchor="middle" fontSize={12.5} fontWeight={600} fill="var(--color-ink)">
          {NODE_LABEL[id]}
        </text>
        <text x={BOX.w / 2} y={40} textAnchor="middle" fontSize={10.5} fill="var(--color-muted)">
          {detail(frame, id).slice(0, 26)}
        </text>
      </g>
    );
  };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`System diagram. ${caption(frame, total)}`}>
      {[...sources].map(([id, p]) => (
        <path key={`e-${id}`} d={curve(p.x + BOX.w / 2, p.y, SERVICE.x - SERVICE.w / 2, SERVICE.y)} fill="none" stroke={id === frame.source ? "var(--color-accent)" : "var(--color-line)"} strokeWidth={id === frame.source ? 2.5 : 1.25} strokeDasharray={id === "clock" ? "4 4" : undefined} />
      ))}
      {[...targets].map(([id, p]) => (
        <path key={`e-${id}`} d={curve(SERVICE.x + SERVICE.w / 2, SERVICE.y, p.x - BOX.w / 2, p.y)} fill="none" stroke={touched(frame, id) ? "var(--color-accent)" : "var(--color-line)"} strokeWidth={touched(frame, id) ? 2.5 : 1.25} />
      ))}

      {/* Packets: the request travels in, then the answer travels back. Keyed so each step replays. */}
      {inPath && frame.outcome !== "time" && (
        <g key={`p-${frame.index}`} className="am-replay-packets">
          <circle r={6} fill="var(--color-accent)">
            <animateMotion dur="0.55s" fill="freeze" path={inPath} />
          </circle>
          <circle r={6} fill={out.color} opacity={0}>
            <set attributeName="opacity" to="1" begin="0.6s" fill="freeze" />
            <animateMotion dur="0.55s" begin="0.6s" fill="freeze" path={inPath} keyPoints="1;0" keyTimes="0;1" calcMode="linear" />
          </circle>
        </g>
      )}

      {[...sources].map(([id, p]) => box(id, p))}
      {[...targets].map(([id, p]) => box(id, p))}

      <g transform={`translate(${SERVICE.x - SERVICE.w / 2} ${SERVICE.y - SERVICE.h / 2})`}>
        <rect width={SERVICE.w} height={SERVICE.h} rx={14} fill="var(--color-panel)" stroke={failing ? "var(--color-bad)" : "var(--color-accent)"} strokeWidth={2.5} />
        <text x={SERVICE.w / 2} y={24} textAnchor="middle" fontSize={13} fontWeight={700} fill="var(--color-ink)">
          {NODE_LABEL.service}
        </text>
        <text x={SERVICE.w / 2} y={44} textAnchor="middle" fontSize={11.5} fontFamily="var(--font-mono)" fill="var(--color-accent)">
          {frame.handler ? `${frame.handler}()` : "waiting"}
        </text>
        <rect x={18} y={56} width={SERVICE.w - 36} height={22} rx={11} fill={out.color} opacity={0.14} />
        <text x={SERVICE.w / 2} y={71} textAnchor="middle" fontSize={11} fontWeight={600} fill={out.color}>
          {out.label}
        </text>
      </g>
      {frame.failing.length > 0 && (
        <g transform={`translate(${SERVICE.x - 70} ${SERVICE.y + SERVICE.h / 2 + 10})`}>
          <rect width={140} height={22} rx={11} fill="var(--color-bad)" />
          <text x={70} y={15} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--color-bad-soft)">
            check failed here
          </text>
        </g>
      )}
    </svg>
  );
}

function Gauges({ metrics }: { metrics: VisualMetric[] }) {
  if (!metrics.length) return null;
  return (
    <ul className="grid gap-2 sm:grid-cols-2" aria-label="Gauges at this step">
      {metrics.map((m) => {
        const pct = m.max ? Math.min(100, (m.value / m.max) * 100) : 0;
        const color = m.tone === "bad" ? "bg-bad" : m.tone === "warn" ? "bg-warn" : "bg-ok";
        return (
          <li key={m.id} className="text-xs">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate">{m.label}</span>
              <span className={cx("font-mono", m.tone === "bad" ? "text-bad" : "text-muted")}>
                {m.value}
                {m.max !== undefined && ` / ${m.max}`}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded bg-panel-2">
              <div className={cx("h-full rounded transition-[width]", color)} style={{ width: `${m.max && m.value > m.max ? 100 : pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Inspector({ frame, built, trace, onOpenFile, onShowStep }: { frame: ReplayFrame; built: BuiltScenario | null; trace: RunTrace; onOpenFile?: (path: string) => void; onShowStep?: (seq: number) => void }) {
  const [showState, setShowState] = useState(false);
  const state = useMemo(() => (showState && built ? stateAt(built, trace, frame.seq) : null), [showState, built, trace, frame.seq]);
  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-muted">#{frame.seq}</span>
        <span className="font-medium">{frame.label}</span>
        <Badge tone={OUTCOME[frame.outcome].tone}>{OUTCOME[frame.outcome].label}</Badge>
        <span className="text-muted">{clock(frame.at)}</span>
      </div>
      {frame.failing.length > 0 && (
        <div role="alert" className="rounded-md border border-bad/40 bg-bad-soft p-2 text-bad">
          Failed check{frame.failing.length > 1 ? "s" : ""} pointing here: {frame.failing.join(", ")}
        </div>
      )}
      {frame.input !== undefined && (
        <div>
          <div className="mb-1 font-medium">{frame.source === "provider" ? "Event delivered" : "Request"}</div>
          <Json value={frame.input} className="max-h-28" />
        </div>
      )}
      {frame.handler && (
        <div>
          <div className="mb-1 font-medium">Your service {frame.outcome === "error" || frame.outcome === "retry" ? "did" : "answered"}</div>
          <code className="block rounded bg-panel-2 p-2 font-mono text-[11px]">{frame.response}</code>
        </div>
      )}
      {frame.dbWrites.length > 0 && (
        <div>
          <div className="mb-1 font-medium">Database writes</div>
          <ul className="space-y-1">
            {frame.dbWrites.map((w, i) => (
              <li key={i}>
                <details>
                  <summary className="cursor-pointer font-mono">
                    {w.op} {w.table}/{w.id}
                    {w.rolledBack && <span className="ml-1 text-warn">(rolled back)</span>}
                  </summary>
                  <div className="mt-1 grid gap-1 sm:grid-cols-2">
                    <Json value={w.before ?? null} className="max-h-32" />
                    <Json value={w.after ?? null} className="max-h-32" />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </div>
      )}
      {frame.effects.length > 0 && (
        <div>
          <div className="mb-1 font-medium">Sent to other services</div>
          <div className="flex flex-wrap gap-1">
            {frame.effects.map((e, i) => (
              <Badge key={i} tone={e.status === "failed" ? "bad" : e.status === "deduped" ? "neutral" : "info"} className="font-mono">
                {e.label} · {e.status}
              </Badge>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {frame.file && onOpenFile && (
          <Button size="sm" variant="primary" onClick={() => onOpenFile(frame.file!)}>
            Open {frame.file.replace(/^src\//, "")}
          </Button>
        )}
        {onShowStep && (
          <Button size="sm" onClick={() => onShowStep(frame.seq)}>
            Show in timeline
          </Button>
        )}
        {built && (
          <Button size="sm" variant="ghost" onClick={() => setShowState((v) => !v)} aria-expanded={showState}>
            {showState ? "Hide" : "Show"} the database at this step
          </Button>
        )}
      </div>
      {state && (
        <div className="space-y-1">
          {Object.entries(state).map(([table, rows]) => (
            <details key={table} open={table !== "slots"}>
              <summary className="cursor-pointer font-medium">
                {table} <span className="text-muted">({Object.keys(rows).length})</span>
              </summary>
              <Json value={rows} className="mt-1 max-h-48" />
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

export interface SystemReplayProps {
  trace: RunTrace;
  result: GradeResult | null;
  metrics?: VisualMetric[] | null;
  built?: BuiltScenario | null;
  /** Controlled position (frame index). Uncontrolled when omitted. */
  index?: number;
  onIndex?: (index: number) => void;
  /** Starting frame when uncontrolled. */
  initialIndex?: number;
  onOpenFile?: (path: string) => void;
  onShowStep?: (seq: number) => void;
  /** Side-by-side use: no inspector, smaller controls. */
  compact?: boolean;
  title?: string;
}

/** The incident as a moving system: play, pause and step through what your code did. */
export function SystemReplay(props: SystemReplayProps) {
  const { trace, result, metrics, built = null, compact = false } = props;
  const replay = useMemo(() => buildReplay(trace, result, metrics), [trace, result, metrics]);
  const n = replay.frames.length;
  const [own, setOwn] = useState(() => Math.min(Math.max(0, props.initialIndex ?? replay.firstFailure ?? 0), Math.max(0, n - 1)));
  const index = Math.min(props.index ?? own, Math.max(0, n - 1));
  const go = (i: number) => {
    const next = Math.min(Math.max(0, i), n - 1);
    if (props.onIndex) props.onIndex(next);
    else setOwn(next);
  };
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    if (props.initialIndex !== undefined) setOwn(props.initialIndex);
  }, [props.initialIndex]);

  useEffect(() => {
    if (!playing) return;
    if (index >= n - 1) return setPlaying(false);
    const t = window.setTimeout(() => go(index + 1), 1300 / speed);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, index, speed, n]);

  if (n === 0) return <p className="p-4 text-xs text-muted">No steps ran, so there is nothing to replay. Fix the problem above and run again.</p>;
  const frame = replay.frames[index];

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("input, select, textarea, summary")) return;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => go(index - 1),
      ArrowRight: () => go(index + 1),
      Home: () => go(0),
      End: () => go(n - 1),
      " ": () => setPlaying((p) => !p),
    };
    if (keys[e.key]) {
      e.preventDefault();
      keys[e.key]();
    }
  };

  return (
    <section className={cx("flex flex-col gap-3", !compact && "p-3")} aria-label={props.title ?? "Incident replay"} tabIndex={0} onKeyDown={onKey}>
      <div className="flex flex-wrap items-center gap-1.5">
        {props.title && <span className="mr-1 text-xs font-medium">{props.title}</span>}
        <Button size="sm" variant="ghost" onClick={() => go(0)} disabled={index === 0} aria-label="First step">⏮</Button>
        <Button size="sm" variant="ghost" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous step">◀</Button>
        <Button size="sm" variant="primary" onClick={() => (index >= n - 1 ? (go(0), setPlaying(true)) : setPlaying((p) => !p))} aria-label={playing ? "Pause" : "Play"}>
          {playing ? "⏸ Pause" : index >= n - 1 ? "↺ Replay" : "▶ Play"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => go(index + 1)} disabled={index >= n - 1} aria-label="Next step">▶</Button>
        <Button size="sm" variant="ghost" onClick={() => go(n - 1)} disabled={index >= n - 1} aria-label="Last step">⏭</Button>
        {!compact && (
          <label className="ml-1 flex items-center gap-1 text-[11px] text-muted">
            Speed
            <select className="h-7 rounded border border-line bg-panel px-1 text-xs" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
            </select>
          </label>
        )}
        {replay.firstFailure !== null && replay.firstFailure !== index && (
          <Button size="sm" onClick={() => (setPlaying(false), go(replay.firstFailure!))}>
            Jump to where it broke
          </Button>
        )}
        <span className="ml-auto text-[11px] text-muted">
          Step {index + 1} of {n} · {clock(frame.at)}
        </span>
      </div>

      <div className="relative" aria-hidden="true">
        <div className="flex h-3 items-end gap-px">
          {replay.frames.map((f) => (
            <div
              key={f.index}
              onClick={() => go(f.index)}
              className={cx("flex-1 cursor-pointer rounded-sm", f.index === index ? "h-3" : "h-2", f.failing.length || f.outcome === "error" ? "bg-bad" : f.outcome === "rejected" || f.outcome === "retry" ? "bg-warn" : f.outcome === "time" ? "bg-line" : "bg-accent/60")}
              title={`#${f.seq} ${f.label}`}
            />
          ))}
        </div>
      </div>
      <input type="range" min={0} max={n - 1} value={index} onChange={(e) => go(Number(e.target.value))} aria-label="Replay position" aria-valuetext={`Step ${index + 1} of ${n}: ${frame.label}`} className="w-full accent-[var(--color-accent)]" />

      <div className={cx("grid gap-3", !compact && "lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]")}>
        <div className="min-w-0 space-y-3">
          <div className="rounded-lg border border-line bg-bg p-2">
            <Diagram frame={frame} nodes={replay.nodes} total={n} />
          </div>
          <Gauges metrics={frame.metrics} />
        </div>
        {!compact && (
          <div className="min-w-0 rounded-lg border border-line p-3">
            <Inspector frame={frame} built={built} trace={trace} onOpenFile={props.onOpenFile} onShowStep={props.onShowStep} />
          </div>
        )}
      </div>
      {compact && <p className="text-[11px] text-muted">{frame.label}: {frame.response}</p>}
      <p className="sr-only" aria-live="polite">
        {caption(frame, n)}
      </p>
    </section>
  );
}
