import { describe, expect, it } from "vitest";
import { mergeProgress, recomputeXp } from "@/app/merge";
import { applyKataResult } from "@/app/progress";
import { withReveals } from "@/app/solutions";
import { emptyProgress } from "@/app/store";
import { fromRow, toRow } from "@/app/sync";

const NOW = Date.UTC(2026, 9, 31, 12);
const kata = { id: "kata:lru-cache", slug: "lru-cache" };

describe("kata progress", () => {
  it("passing every visible scenario completes the kata once and earns practice points", () => {
    const first = applyKataResult(emptyProgress("u"), kata, true, NOW, "UTC");
    expect(first.completed).toEqual({ xp: 20, forfeited: false });
    expect(first.progress.katas?.[kata.slug]?.status).toBe("completed");
    expect(first.progress.milestones["first-kata"]).toBe(NOW);
    expect(first.progress.xp).toBe(20);
    const again = applyKataResult(first.progress, kata, true, NOW + 1000, "UTC");
    expect(again.completed).toBeNull();
    expect(again.progress.xp).toBe(20);
  });

  it("a failing run records the attempt and the practice day without completing", () => {
    const r = applyKataResult(emptyProgress("u"), kata, false, NOW, "UTC");
    expect(r.completed).toBeNull();
    expect(r.progress.katas?.[kata.slug]?.status).toBe("in_progress");
    expect(r.progress.practiceDays).toEqual(["2026-10-31"]);
    expect(r.progress.xp).toBe(0);
  });

  it("opening the solution first means no points, and a merge never restores them", () => {
    const revealed = withReveals(emptyProgress("u"), [{ exerciseId: kata.id, at: NOW - 1 }]);
    const r = applyKataResult(revealed, kata, true, NOW, "UTC");
    expect(r.completed).toEqual({ xp: 0, forfeited: true });
    const solvedElsewhere = applyKataResult(emptyProgress("u"), kata, true, NOW, "UTC").progress;
    expect(mergeProgress(solvedElsewhere, revealed).xp).toBe(0);
  });

  it("merges kata progress from devices and from progress saved before katas existed", () => {
    const old = { ...emptyProgress("u"), katas: undefined };
    const merged = mergeProgress(old, applyKataResult(emptyProgress("u"), kata, true, NOW, "UTC").progress);
    expect(merged.katas?.[kata.slug]?.status).toBe("completed");
    expect(merged.xp).toBe(20);
    expect(recomputeXp(merged)).toBe(20);
  });

  it("syncs kata completions with the rest of progress, in both directions", () => {
    const solved = applyKataResult(emptyProgress("u"), kata, true, NOW, "UTC").progress;
    const row = toRow.progress(solved, "user-1");
    expect(row.data.katas?.[kata.slug]?.status).toBe("completed");
    expect(fromRow.progress(row, "u").katas?.[kata.slug]?.status).toBe("completed");
  });

  it("syncs kata drafts as their own workspace kind", () => {
    const ws = fromRow.workspace(
      { user_id: "user-1", key: "kata:lru-cache", files: { "solution.py": "class LRUCache: ..." }, active_file: "solution.py", seed: 1, note: "", updated_at: new Date(NOW).toISOString() } as unknown as Parameters<typeof fromRow.workspace>[0],
      "u",
    );
    expect(ws).toMatchObject({ kind: "kata", drillId: "lru-cache", activeFile: "solution.py" });
  });
});
