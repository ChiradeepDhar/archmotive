import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { GradeResult } from "@/engine/grade";
import { compact } from "@/engine/scenario";
import type { ProjectFiles, RunTrace } from "@/engine/types";
import type { Mission } from "@/content";
import { useApp } from "@/app/AppContext";
import { CoachError, askCoach, getEditorial, usePremium, type CoachRequest } from "@/app/premium";
import { Button, cx } from "@/ui/kit";

type Ask = Pick<CoachRequest, "mode" | "hintLevel" | "question">;

/** What the coach is told about the latest run: the verdict, failing checks first, and one step to explain. */
function summarise(trace: RunTrace, result: GradeResult): NonNullable<CoachRequest["run"]> {
  const checks = [...result.checks]
    .sort((a, b) => Number(a.status === "passed") - Number(b.status === "passed"))
    .slice(0, 10)
    .map((c) => ({ title: c.title, status: c.status, summary: c.summary.slice(0, 300), evidence: c.evidence.slice(0, 3).map((e) => `${e.seqs.map((s) => `#${s}`).join(" ")} ${e.detail}`.slice(0, 240)) }));
  const seq = result.checks.find((c) => c.status === "failed")?.evidence[0]?.seqs[0];
  const rec = trace.steps.find((r) => r.seq === seq);
  return {
    verdict: result.verdict,
    headline: result.headline,
    checks,
    step: rec ? { seq: rec.seq, label: rec.label, response: rec.status === "ok" || rec.status === "nack" ? compact(rec.value, 200) : `${rec.status} ${rec.error?.message ?? ""}`.trim() } : undefined,
  };
}

function Upsell({ interested, onInterest }: { interested: boolean; onInterest: () => void }) {
  return (
    <div className="space-y-3 text-sm">
      <p className="font-medium">A coach that has read your code and your run.</p>
      <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
        <li>A three-step hint ladder: a nudge, where to look, then the concept. It never hands you the fix.</li>
        <li>"Explain this step": why your service answered the way it did at the moment it broke.</li>
        <li>After you pass: a senior-engineer review and the editorial with two known approaches.</li>
      </ul>
      <p className="text-xs">Premium is in early access and not on sale yet.</p>
      {interested ? (
        <p role="status" className="rounded-md bg-ok-soft p-2 text-xs text-ok">
          Thanks. You are on the early-access list.
        </p>
      ) : (
        <Button size="sm" variant="primary" onClick={onInterest}>
          I'd use this: add me to early access
        </Button>
      )}
      <Link to="/premium" className="block text-xs text-accent underline">
        What Premium includes
      </Link>
    </div>
  );
}

export function Coach({ mission, revision, files, shown }: { mission: Mission; revision: number; files: ProjectFiles; shown: { trace: RunTrace; result: GradeResult } | null }) {
  const { cloud, account, openSignIn } = useApp();
  const signedIn = !!account && !account.expired;
  const premium = usePremium(signedIn ? account!.id : null);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CoachError | null>(null);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [question, setQuestion] = useState("");
  const [editorial, setEditorial] = useState<Awaited<ReturnType<typeof getEditorial>> | undefined>();
  const abort = useRef<AbortController | null>(null);
  const run = useMemo(() => (shown ? summarise(shown.trace, shown.result) : null), [shown]);
  const exerciseId = mission.kind === "chapter" ? mission.id : `drill:${mission.id}`;

  // A new run starts a new conversation: hints climb again from the first rung.
  useEffect(() => {
    setHintsUsed(0);
    setEditorial(undefined);
  }, [run?.headline, shown?.trace.seed]);
  useEffect(() => () => abort.current?.abort(), []);

  if (!cloud) return <p className="p-3 text-xs text-muted">The AI coach is part of the online version of Archmotive.</p>;
  if (!signedIn)
    return (
      <div className="space-y-2 p-3 text-sm">
        <p>The coach reads your code and your latest run, then helps you reason about it.</p>
        <Button size="sm" variant="primary" onClick={() => openSignIn("coach")}>
          Sign in to use the coach
        </Button>
      </div>
    );
  if (premium.loading) return <p className="p-3 text-xs text-muted">Checking your plan…</p>;
  if (!premium.premium)
    return (
      <div className="p-3">
        <Upsell interested={premium.interested} onInterest={premium.registerInterest} />
      </div>
    );

  const ask = async (a: Ask) => {
    abort.current?.abort();
    const ctrl = (abort.current = new AbortController());
    setBusy(true);
    setError(null);
    setAnswer("");
    try {
      await askCoach({ ...a, exerciseId, revision, files, run }, (t) => setAnswer((s) => s + t), ctrl.signal);
      if (a.mode === "hint") setHintsUsed((n) => Math.max(n, a.hintLevel ?? 1));
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError(e instanceof CoachError ? e : new CoachError(String(e), "network"));
    } finally {
      if (abort.current === ctrl) setBusy(false);
    }
  };

  const showEditorial = async () => {
    setBusy(true);
    setError(null);
    try {
      setEditorial(await getEditorial({ mode: "editorial", exerciseId, revision, files, run }));
    } catch (e) {
      setError(e instanceof CoachError ? e : new CoachError(String(e), "network"));
    } finally {
      setBusy(false);
    }
  };

  const failed = run && run.verdict !== "passed";
  const passed = run?.verdict === "passed";
  return (
    <div className="space-y-3 p-3 text-xs">
      {!run && <p className="text-muted">Run the scenario first; the coach works from your latest run.</p>}
      {failed && (
        <div className="space-y-1.5">
          <div className="font-medium">Hints, one rung at a time</div>
          <div className="flex flex-wrap gap-1.5">
            {([1, 2, 3] as const).map((level) => (
              <Button key={level} size="sm" variant={level === hintsUsed + 1 ? "primary" : "secondary"} disabled={busy || level > hintsUsed + 1} onClick={() => ask({ mode: "hint", hintLevel: level })}>
                {["", "1 · A nudge", "2 · Where to look", "3 · The concept"][level]}
              </Button>
            ))}
          </div>
          {run.step && (
            <Button size="sm" disabled={busy} onClick={() => ask({ mode: "explain" })}>
              Explain step #{run.step.seq}, where it broke
            </Button>
          )}
        </div>
      )}
      {passed && (
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => ask({ mode: "review" })}>
            Review my solution
          </Button>
          <Button size="sm" disabled={busy} onClick={showEditorial}>
            Show the editorial
          </Button>
        </div>
      )}
      <form
        className="space-y-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (question.trim()) ask({ mode: "ask", question: question.trim() });
        }}
      >
        <label htmlFor="coach-q" className="font-medium">
          Ask about this run
        </label>
        <textarea id="coach-q" value={question} onChange={(e) => setQuestion(e.target.value.slice(0, 500))} rows={2} className="w-full rounded border border-line bg-panel-2 p-2" placeholder="Why does the second webhook send another email?" />
        <Button size="sm" type="submit" disabled={busy || !question.trim()}>
          Ask
        </Button>
      </form>

      {(busy || answer) && (
        <div className="rounded-md border border-accent/30 bg-accent-soft/40 p-3" aria-live="polite" aria-busy={busy}>
          <div className="mb-1 font-medium text-accent">Coach</div>
          <div className="whitespace-pre-wrap leading-relaxed text-ink">{answer || "Thinking…"}</div>
        </div>
      )}
      {error && (
        <div role="alert" className={cx("rounded-md p-2.5", error.problem === "disabled" ? "bg-panel-2 text-muted" : "bg-warn-soft text-warn")}>
          {error.message}
        </div>
      )}
      {editorial !== undefined && (
        <div className="space-y-2">
          <div className="font-medium">Editorial: known approaches</div>
          {!editorial && <p className="text-muted">No editorial is published for this exercise yet.</p>}
          {editorial &&
            (["reference", "alternative"] as const).map((k) =>
              editorial[k] ? (
                <details key={k} open={k === "reference"}>
                  <summary className="cursor-pointer">{k === "reference" ? "Reference approach" : "An alternative approach"}</summary>
                  {Object.entries(editorial[k]!).map(([path, text]) => (
                    <div key={path} className="mt-1">
                      <div className="font-mono text-muted">{path}</div>
                      <pre className="max-h-64 overflow-auto rounded bg-panel-2 p-2 font-mono text-[11px]">{text}</pre>
                    </div>
                  ))}
                </details>
              ) : null,
            )}
        </div>
      )}
      <p className="text-[11px] text-muted">
        The coach sends your code and this run to Anthropic to write its reply. Archmotive keeps only how many replies you used.
      </p>
    </div>
  );
}
