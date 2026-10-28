import type { VerifyResult } from "@/engine/lab/verify";
import { Badge, StatusIcon } from "@/ui/kit";

const KIND = { reproducer: "Reproduces the incident", regression: "Existing behaviour", variant: "Unseen variant" } as const;

/** The graded result of a submission: four criteria, the checks behind each, and the frozen patch. */
export function LabResults({ result, submittedAt, writeupRecorded }: { result: VerifyResult; submittedAt: number | null; writeupRecorded: boolean }) {
  if (result.verdict === "platform_error") {
    return (
      <div role="alert" className="m-3 rounded-md border border-warn/40 bg-warn-soft p-3 text-sm text-warn">
        <div className="font-semibold">{result.update ? "This lab needs a newer version of Archmotive" : "We couldn't grade this"}</div>
        <p className="mt-1 text-xs">{result.update ? "Reload the page to update, then submit again." : `The grader itself failed, not your code: ${result.platformError}. Your work is saved; try again.`}</p>
      </div>
    );
  }
  const passed = result.verdict === "passed";
  return (
    <div className="space-y-3 p-3 text-xs">
      <div className={passed ? "rounded-md border border-ok/40 bg-ok-soft p-3" : "rounded-md border border-line bg-panel-2 p-3"}>
        <div className={passed ? "text-sm font-semibold text-ok" : "text-sm font-semibold"}>{passed ? "Incident fixed. Every criterion passed." : "Not yet. The criteria below show what is left."}</div>
        <div className="mt-1 text-muted">
          {submittedAt ? `Submitted ${new Date(submittedAt).toLocaleString()}` : "Checked, not recorded (sign in to record submissions)"} · patch {result.patchSha256.slice(0, 12)} · {result.changed.length} file{result.changed.length === 1 ? "" : "s"} changed · graded in {(result.wallMs / 1000).toFixed(1)} s
        </div>
      </div>
      <ol className="space-y-2">
        {result.criteria.map((c, i) => (
          <li key={c.id} className="rounded-md border border-line p-2.5">
            <div className="flex items-start gap-2">
              <StatusIcon status={c.status} />
              <div className="min-w-0">
                <div className="font-medium">
                  {i + 1}. {c.title}
                </div>
                <div className="text-muted">{c.summary}</div>
              </div>
            </div>
            {c.checks.filter((o) => o.status === "failed").length > 0 && (
              <ul className="mt-2 space-y-1 pl-6">
                {c.checks
                  .filter((o) => o.status === "failed")
                  .slice(0, 6)
                  .map((o, j) => (
                    <li key={j}>
                      <span className="font-medium">{o.title}</span> <Badge>{KIND[o.kind]}</Badge>
                      {o.seed !== 1 && <span className="ml-1 text-muted">variant {o.seed}</span>}
                      <div className="text-bad">{o.message}</div>
                      {o.notes.map((n, k) => (
                        <div key={k} className="text-muted">
                          {n}
                        </div>
                      ))}
                    </li>
                  ))}
              </ul>
            )}
          </li>
        ))}
        <li className="rounded-md border border-line p-2.5">
          <div className="flex items-start gap-2">
            <StatusIcon status={writeupRecorded ? "passed" : "idle"} />
            <div>
              <div className="font-medium">5. Write-up recorded</div>
              <div className="text-muted">{writeupRecorded ? "Your reproduction, root cause, fix and validation are saved with this submission." : "Recorded when you submit while signed in."}</div>
            </div>
          </div>
        </li>
      </ol>
      <p className="text-[11px] text-muted">Checks run in your browser, so results are for practice: they are not proctored.</p>
    </div>
  );
}
