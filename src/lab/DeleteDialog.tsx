import { Button } from "@/ui/kit";
import { Modal } from "@/ui/Modal";

/**
 * Confirms deleting a file or a folder. Files from the starting repository can be restored from
 * Changes; files the learner created are gone for good, so the dialog says which is which.
 */
export function DeleteDialog({ target, paths, starting, onCancel, onConfirm }: { target: { path: string; folder: boolean }; paths: string[]; starting: Record<string, string>; onCancel: () => void; onConfirm: () => void }) {
  const created = paths.filter((p) => !(p in starting));
  const restorable = paths.length - created.length;
  return (
    <Modal labelledBy="lab-delete-title" describedBy="lab-delete-body" onClose={onCancel}>
      <h2 id="lab-delete-title" className="text-lg font-semibold">
        Delete {target.folder ? `the folder ${target.path}/` : target.path}?
      </h2>
      <div id="lab-delete-body" className="mt-3 space-y-2 text-sm">
        {target.folder && (
          <p>
            It holds {paths.length} file{paths.length === 1 ? "" : "s"}
            {paths.length <= 6 ? `: ${paths.map((p) => p.slice(target.path.length + 1)).join(", ")}` : ""}.
          </p>
        )}
        {created.length > 0 && (
          <p>
            {created.length < paths.length ? `You created ${created.length} of them, so those` : paths.length === 1 ? "You created this file, so it" : "You created these files, so they"} can't be brought back once deleted.
          </p>
        )}
        {restorable > 0 && <p className="text-muted">{restorable === paths.length ? (paths.length === 1 ? "It's" : "They're") : `The other ${restorable} are`} part of the starting repository: Changes → Restore brings {restorable === 1 ? "it" : "them"} back.</p>}
        <p className="text-muted">Code that imports a deleted file fails when it runs, and the deletion is part of the patch you submit.</p>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button data-autofocus onClick={onCancel}>
          Keep {paths.length === 1 ? "it" : "them"}
        </Button>
        <Button variant="danger" onClick={onConfirm}>
          Delete
        </Button>
      </div>
    </Modal>
  );
}
