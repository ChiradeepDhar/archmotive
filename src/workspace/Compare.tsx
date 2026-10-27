// Replay: two implementations, the same scenario version, seed and runner.
import { useEffect, useMemo, useState } from "react";
import { compact } from "@/engine/scenario";
import { RunnerUnavailableError } from "@/engine/client";
import type { ProjectFiles, RunTrace } from "@/engine/types";
import type { Mission } from "@/content";
import { runMission, type RunOutcome } from "@/app/run";
import { SystemReplay } from "./replay/SystemReplay";
import { alignSteps } from "./replay/frames";
import { Badge, Button, StatusIcon, Tabs } from "@/ui/kit";
import { SourceDiff } from "./CodeEditor";

function effectCounts(t: RunTrace) {
  const m = new Map<string, number>();
  for (const e of t.effects) {
    if (e.status !== "delivered") continue;
    const k = `${e.kind}${e.kind === "email" ? ` ${String(e.data.template)}` : ""} · ${String(e.data.reservationId ?? "")}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

function stepOutcome(t: RunTrace, stepId: string) {
  const attempts = t.steps.filter((s) => s.stepId === stepId);
  const last = attempts[attempts.length - 1];
  if (!last) return "did not run";
  const v = last.status === "ok" || last.status === "nack" ? compact(last.value, 70) : last.status === "threw" ? `threw ${last.error?.message ?? ""}` : last.status;
  return attempts.length > 1 ? `${v} (after ${attempts.length} attempts)` : v;
}

export function Compare({
  mission,
  seed,
  before,
  after,
  dark,
  onClose,
}: {
  mission: Mission;
  seed: number;
  before: { label: string; files: ProjectFiles };
  after: { label: string; files: ProjectFiles };
  dark: boolean;
  onClose: () => void;
}) {
  const [res, setRes] = useState<{ a: RunOutcome; b: RunOutcome } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"behaviour" | "replay" | "source">("behaviour");
  const [pos, setPos] = useState(0);
  const files = useMemo(() => [...new Set([...Object.keys(before.files), ...Object.keys(after.files)])].sort(), [before, after]);
  const changed = files.filter((f) => before.files[f] !== after.files[f]);
  const [file, setFile] = useState(changed[0] ?? files[0]);

  useEffect(() => {
    let live = true;
    Promise.all([runMission(mission, before.files, [seed]), runMission(mission, after.files, [seed])])
      .then(([[a], [b]]) => live && setRes({ a, b }))
      .catch((e) => live && setError(e instanceof RunnerUnavailableError ? e.message : `Comparison failed: ${String(e)}`));
    return () => {
      live = false;
    };
  }, [mission, seed, before, after]);

  const diffSteps = useMemo(() => {
    if (!res) return [];
    return res.a.built.steps
      .filter((s) => s.kind !== "advance")
      .map((s) => ({ id: s.id, label: s.label, a: stepOutcome(res.a.trace, s.id), b: stepOutcome(res.b.trace, s.id) }))
      .filter((d) => d.a !== d.b);
  }, [res]);

  const aligned = useMemo(() => (res ? alignSteps(res.a.trace, res.b.trace) : []), [res]);

  const effects = useMemo(() => {
    if (!res) return [];
    const a = effectCounts(res.a.trace);
    const b = effectCounts(res.b.trace);
    return [...new Set([...a.keys(), ...b.keys()])].sort().map((k) => ({ k, a: a.get(k) ?? 0, b: b.get(k) ?? 0 }));
  }, [res]);

  return (
    <div className="flex h-full min-h-0 flex-col" role="region" aria-label="Replay comparison">
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-line px-3 py-2">
        <div className="text-sm font-medium">Replay comparison</div>
        <Tabs label="Comparison view" value={tab} onChange={setTab} tabs={[{ id: "behaviour", label: "Behaviour" }, { id: "replay", label: "Replay side by side" }, { id: "source", label: `Source (${changed.length} changed)` }]} />
        <span className="text-[11px] text-muted">
          Same scenario v{mission.scenario.version}, seed {seed}, runner and starting data for both.
        </span>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onClose}>
          Close
        </Button>
      </div>
      {error && (
        <p role="alert" className="m-3 text-xs text-bad">
          {error}
        </p>
      )}
      {tab === "behaviour" && (
        <div className="min-h-0 flex-1 overflow-auto p-3 text-xs">
          {!res && !error && <p className="text-muted">Running both versions…</p>}
          {res && (
            <div className="space-y-5">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="text-left text-muted">
                    <th className="py-1 font-medium">Check</th>
                    <th className="w-40 py-1 font-medium">{before.label}</th>
                    <th className="w-40 py-1 font-medium">{after.label}</th>
                  </tr>
                </thead>
                <tbody>
                  {res.a.result.checks.map((c, i) => {
                    const other = res.b.result.checks[i];
                    return (
                      <tr key={c.id} className="border-t border-line/70">
                        <td className="py-1.5 pr-2">{c.title}</td>
                        <td className="py-1.5">
                          <StatusIcon status={c.status} />
                        </td>
                        <td className="py-1.5">
                          <span className="inline-flex items-center gap-1.5">
                            <StatusIcon status={other.status} />
                            {c.status !== other.status && <Badge tone={other.status === "passed" ? "ok" : "bad"}>{other.status === "passed" ? "fixed" : "regressed"}</Badge>}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div>
                <h3 className="mb-1 font-semibold">External effects</h3>
                <table className="w-full">
                  <tbody>
                    {effects.map((e) => (
                      <tr key={e.k} className="border-t border-line/70">
                        <td className="py-1 font-mono">{e.k}</td>
                        <td className="w-40 py-1">{e.a}</td>
                        <td className="w-40 py-1">
                          {e.b}
                          {e.a !== e.b && <span className="ml-1.5 text-warn">changed</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <h3 className="mb-1 font-semibold">Responses that differ ({diffSteps.length})</h3>
                {diffSteps.length === 0 && <p className="text-muted">Every step returned the same response.</p>}
                <ul className="space-y-1.5">
                  {diffSteps.map((d) => (
                    <li key={d.id} className="rounded border border-line p-2">
                      <div className="font-medium">{d.label}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-muted">
                        {before.label}: {d.a}
                      </div>
                      <div className="font-mono text-[11px]">
                        {after.label}: {d.b}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      )}
      {tab === "replay" && (
        <div className="min-h-0 flex-1 overflow-auto p-3">
          {!res && !error && <p className="text-xs text-muted">Running both versions…</p>}
          {res && (
            <div className="grid gap-4 xl:grid-cols-2">
              <SystemReplay compact title={before.label} trace={res.a.trace} result={res.a.result} metrics={res.a.metrics} built={res.a.built} index={pos} onIndex={setPos} />
              <SystemReplay
                compact
                title={after.label}
                trace={res.b.trace}
                result={res.b.result}
                metrics={res.b.metrics}
                built={res.b.built}
                index={aligned[pos] ?? 0}
                onIndex={(i) => setPos(Math.max(0, aligned.findIndex((x) => x >= i)))}
              />
            </div>
          )}
        </div>
      )}
      {tab === "source" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap gap-1 px-3 py-1.5">
            {files.map((f) => (
              <button key={f} onClick={() => setFile(f)} className={`rounded px-2 py-0.5 font-mono text-[11px] ${f === file ? "bg-panel-2 text-ink" : "text-muted"}`}>
                {f}
                {changed.includes(f) ? " •" : ""}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1">
            <SourceDiff original={before.files[file] ?? ""} modified={after.files[file] ?? ""} path={file} dark={dark} />
          </div>
        </div>
      )}
    </div>
  );
}
