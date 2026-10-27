import { useState } from "react";
import type { ReactNode } from "react";
import { HANDLER_FILES } from "@/engine/contract";
import { CTX_API, RUNTIME_RULES, type Mission } from "@/content";
import { useContent } from "@/app/ContentContext";
import type { CheckpointRec, RunRec } from "@/app/store";
import { Badge, Button, Tabs } from "@/ui/kit";

export type BriefTab = "brief" | "contract" | "hints" | "coach" | "notes" | "history";

const time = (ms: number) => new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function Brief({
  mission,
  tab,
  onTab,
  addedNote,
  note,
  onNote,
  checkpoints,
  runs,
  onRestore,
  onCompare,
  onOpenRun,
  coach,
}: {
  mission: Mission;
  tab: BriefTab;
  onTab: (t: BriefTab) => void;
  addedNote?: string;
  note: string;
  onNote: (v: string) => void;
  checkpoints: CheckpointRec[];
  runs: RunRec[];
  onRestore: (c: CheckpointRec) => void;
  onCompare: (c: CheckpointRec) => void;
  onOpenRun: (r: RunRec) => void;
  /** The AI coach panel, rendered under the Coach tab. */
  coach?: ReactNode;
}) {
  const [revealed, setRevealed] = useState(0);
  const { conceptTitle } = useContent();
  const handlers = mission.scenario.requiredHandlers;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-line px-3 py-1.5">
        <Tabs
          label="Mission information"
          value={tab}
          onChange={onTab}
          tabs={[
            { id: "brief", label: "Brief" },
            { id: "contract", label: "Contract" },
            { id: "hints", label: `Hints${revealed ? ` ${revealed}/${mission.hints.length}` : ""}` },
            { id: "coach", label: "Coach ✦" },
            { id: "notes", label: "Notes" },
            { id: "history", label: "History" },
          ]}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-4 text-sm leading-relaxed" role="tabpanel">
        {tab === "brief" && (
          <div className="space-y-4">
            {addedNote && <div className="rounded-md border border-info/40 bg-info-soft p-2.5 text-xs text-info">{addedNote}</div>}
            <p>{mission.incident}</p>
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Requirements</h3>
              <ul className="space-y-1.5">
                {mission.requirements.map((r, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-muted" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-wrap gap-1">
              {mission.concepts.map((c) => (
                <Badge key={c} tone="accent">
                  {conceptTitle(c)}
                </Badge>
              ))}
              <Badge>about {mission.minutes} min</Badge>
            </div>
            <p className="text-xs text-muted">
              Done when every check passes. Run as often as you like; nothing is graded on speed or number of attempts.
            </p>
          </div>
        )}
        {tab === "contract" && (
          <div className="space-y-4 text-xs">
            <div>
              <h3 className="mb-1.5 font-semibold">Handlers this scenario calls</h3>
              <ul className="space-y-1 font-mono">
                {handlers.map((h) => (
                  <li key={h}>
                    {HANDLER_FILES[h]} → export function {h}(input, ctx)
                  </li>
                ))}
              </ul>
            </div>
            {CTX_API.map((g) => (
              <div key={g.group}>
                <h3 className="mb-1.5 font-semibold">{g.group}</h3>
                <dl className="space-y-1.5">
                  {g.items.map((it) => (
                    <div key={it.signature}>
                      <dt className="font-mono text-[11px] text-ink">{it.signature}</dt>
                      <dd className="text-muted">{it.description}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
            <div>
              <h3 className="mb-1.5 font-semibold">The simulated environment</h3>
              <ul className="list-disc space-y-1 pl-4 text-muted">
                {RUNTIME_RULES.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {tab === "hints" && (
          <div className="space-y-3">
            <p className="text-xs text-muted">Hints are optional and revealed one at a time. Using them changes nothing about your result.</p>
            {mission.hints.slice(0, revealed).map((h, i) => (
              <div key={i} className="rounded-md border border-line p-3">
                <div className="text-xs font-semibold">{h.title}</div>
                <p className="mt-1">{h.body}</p>
              </div>
            ))}
            {revealed < mission.hints.length && (
              <Button size="sm" onClick={() => setRevealed(revealed + 1)}>
                Show hint {revealed + 1} of {mission.hints.length}
              </Button>
            )}
          </div>
        )}
        {tab === "coach" && coach}
        {tab === "notes" && (
          <div className="flex h-full flex-col gap-2">
            <label htmlFor="am-notes" className="text-xs text-muted">
              Private engineering notes: your reasoning, trade-offs, what you would ask the team. Saved on this device with your draft; never graded.
            </label>
            <textarea
              id="am-notes"
              value={note}
              onChange={(e) => onNote(e.target.value)}
              className="min-h-48 flex-1 resize-none rounded-md border border-line bg-panel-2 p-2.5 font-mono text-xs"
              placeholder="Why did the duplicate get through? What did I choose, and what does it cost?"
            />
          </div>
        )}
        {tab === "history" && (
          <div className="space-y-5 text-xs">
            <div>
              <h3 className="mb-1.5 font-semibold">Checkpoints</h3>
              {checkpoints.length === 0 && <p className="text-muted">No checkpoints yet. Save one before trying a risky change.</p>}
              <ul className="space-y-1.5">
                {checkpoints.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 rounded-md border border-line px-2.5 py-1.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{c.label}</span>
                      <span className="text-muted">
                        {time(c.createdAt)}
                        {c.auto ? " · automatic" : ""}
                      </span>
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => onCompare(c)}>
                      Compare
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onRestore(c)}>
                      Restore
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-1.5 font-semibold">Previous runs of this mission</h3>
              {runs.length === 0 && <p className="text-muted">No runs yet.</p>}
              <ul className="space-y-1">
                {runs.map((r) => (
                  <li key={r.id}>
                    <button onClick={() => onOpenRun(r)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-panel-2">
                      <Badge tone={r.verdict === "passed" ? "ok" : r.verdict === "error" ? "warn" : "bad"}>
                        {r.verdict === "error" ? r.runStatus.replace("_", " ") : `${r.passed}/${r.total}`}
                      </Badge>
                      <span className="text-muted">{time(r.createdAt)}</span>
                      <span className="ml-auto text-muted">seed {r.seed}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
