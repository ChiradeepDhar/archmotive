import { useId, useState } from "react";
import type { Lab } from "@/content";
import { Modal } from "@/ui/Modal";
import { Button } from "@/ui/kit";

export type Writeup = Record<keyof Lab["writeup"], string>;

const FIELDS: (keyof Lab["writeup"])[] = ["reproduction", "rootCause", "fix", "validation"];
const LABELS: Record<keyof Lab["writeup"], string> = { reproduction: "Reproduction", rootCause: "Root cause", fix: "Your fix", validation: "Validation" };
const MIN = 20;

/** Collects the write-up, then submits: the patch is frozen and graded against the lab's checks. */
export function SubmitDialog({
  lab,
  draft,
  changedCount,
  busy,
  onDraft,
  onCancel,
  onSubmit,
}: {
  lab: Lab;
  draft: Writeup;
  changedCount: number;
  busy: boolean;
  onDraft: (w: Writeup) => void;
  onCancel: () => void;
  onSubmit: (w: Writeup) => void;
}) {
  const id = useId();
  const [tried, setTried] = useState(false);
  const short = FIELDS.filter((f) => draft[f].trim().length < MIN);
  return (
    <Modal labelledBy={`${id}-title`} describedBy={`${id}-body`} onClose={onCancel} className="am-pop max-h-[90vh] w-full max-w-2xl overflow-auto rounded-xl border border-line bg-panel p-6 shadow-2xl">
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        Submit your fix
      </h2>
      <p id={`${id}-body`} className="mt-1 text-sm text-muted">
        Your {changedCount} changed file{changedCount === 1 ? "" : "s"} are frozen as a patch and graded: the incident is fixed, existing behaviour is kept, the fix holds on unseen variants, and a test you added proves it. Explain your work as you would in a pull request.
      </p>
      <form
        className="mt-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (!short.length) onSubmit(draft);
        }}
      >
        {FIELDS.map((f, i) => (
          <div key={f}>
            <label htmlFor={`${id}-${f}`} className="block text-sm font-medium">
              {LABELS[f]}
            </label>
            <p className="text-xs text-muted">{lab.writeup[f]}</p>
            <textarea
              id={`${id}-${f}`}
              data-autofocus={i === 0 ? true : undefined}
              rows={3}
              value={draft[f]}
              maxLength={4000}
              onChange={(e) => onDraft({ ...draft, [f]: e.target.value })}
              aria-invalid={tried && short.includes(f)}
              className="mt-1 w-full rounded-md border border-line bg-panel-2 p-2 text-sm"
            />
            {tried && short.includes(f) && <p className="text-xs text-bad">Write at least {MIN} characters.</p>}
          </div>
        ))}
        {changedCount === 0 && <p className="rounded-md bg-warn-soft p-2 text-xs text-warn">You haven't changed any files yet, so there is nothing to grade.</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" onClick={onCancel}>
            Keep working
          </Button>
          <Button type="submit" variant="primary" disabled={busy || changedCount === 0}>
            {busy ? "Grading…" : "Grade and submit"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
