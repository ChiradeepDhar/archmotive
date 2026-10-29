import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import {
  db,
  __setStorageForTests,
  emptyProgress,
  onWorkspaceChange,
  workspaceKey,
  type WorkspaceRec,
} from "@/app/store";
import { fromRow, toRow } from "@/app/sync";
import { planGuestMigration } from "@/app/merge";
import {
  DOCUMENT_FILE,
  mergeLearningFiles,
  readDocument,
} from "@/system-design/model";
const file = (fields: Record<string, { at: number; value: unknown }>) => ({
  [DOCUMENT_FILE]: JSON.stringify({ version: 1, fields }),
});
const record = (
  owner: string,
  files: Record<string, string>,
): WorkspaceRec => ({
  owner,
  key: workspaceKey(owner, "academy", "lesson-request-journey"),
  kind: "academy",
  files,
  seed: 1,
  updatedAt: 100,
});
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  __setStorageForTests(null);
});
describe("academy local-first persistence", () => {
  it("restores notes, answers and completion without mixing owners", async () => {
    await db.putWorkspace(
      record(
        "guest",
        file({
          notes: { at: 1, value: "my decision" },
          "answer-timeout": { at: 2, value: 1 },
          completedAt: { at: 3, value: 3 },
        }),
      ),
    );
    expect(await db.allWorkspaces("u:other")).toEqual([]);
    const saved = await db.getWorkspace(
      workspaceKey("guest", "academy", "lesson-request-journey"),
    );
    expect(readDocument(saved!.files).fields.notes.value).toBe("my decision");
    expect(await db.pending("guest")).toEqual([]);
    expect((await db.exportAll("guest")).workspaces[0].kind).toBe("academy");
  });
  it("round trips its kind through the existing cloud transport", () => {
    const original = record(
      "u:abc",
      file({ notes: { at: 1, value: "cloud note" } }),
    );
    expect(
      fromRow.workspace(toRow.workspace(original, "abc"), "u:abc"),
    ).toMatchObject(original);
  });
  it("merges independent fields and preserves completion on guest migration", () => {
    const guest = record(
      "guest",
      file({
        bookmark: { at: 20, value: true },
        completedAt: { at: 30, value: 30 },
      }),
    );
    const account = record(
      "u:abc",
      file({
        notes: { at: 40, value: "account note" },
        completedAt: { at: 50, value: 50 },
      }),
    );
    const plan = planGuestMigration(
      {
        workspaces: [guest],
        checkpoints: [],
        runs: [],
        progress: emptyProgress("guest"),
      },
      {
        workspaces: [account],
        checkpoints: [],
        runs: [],
        progress: emptyProgress("u:abc"),
      },
      "u:abc",
      100,
    );
    const doc = readDocument(plan.workspaces[0].files);
    expect(doc.fields.notes.value).toBe("account note");
    expect(doc.fields.bookmark.value).toBe(true);
    expect(doc.fields.completedAt.value).toBe(30);
    expect(plan.checkpoints).toEqual([]);
  });
  it("keeps newer edits, supports unbookmarking, and ignores corrupt documents", () => {
    const a = file({
        bookmark: { at: 1, value: true },
        notes: { at: 4, value: "new" },
      }),
      b = file({
        bookmark: { at: 5, value: false },
        notes: { at: 2, value: "old" },
      });
    expect(readDocument(mergeLearningFiles(a, b)).fields).toEqual({
      bookmark: { at: 5, value: false },
      notes: { at: 4, value: "new" },
    });
    expect(readDocument({ [DOCUMENT_FILE]: "{" }).fields).toEqual({});
    expect(mergeLearningFiles(a, b)).toEqual(mergeLearningFiles(b, a));
    const merged = mergeLearningFiles(a, b);
    expect(mergeLearningFiles(merged, b)).toEqual(merged);
  });
  it("notifies mounted views of cloud changes and deletion, and deletes only the selected owner", async () => {
    const notices: string[] = [];
    const off = onWorkspaceChange((owner) => notices.push(owner));
    await db.putWorkspace(record("u:a", file({})), { fromSync: true });
    await db.putWorkspace(record("u:b", file({})));
    await db.deleteOwner("u:a");
    off();
    expect(notices).toEqual(["u:a", "u:b", "u:a"]);
    expect(await db.allWorkspaces("u:a")).toEqual([]);
    expect(await db.allWorkspaces("u:b")).toHaveLength(1);
  });
});
