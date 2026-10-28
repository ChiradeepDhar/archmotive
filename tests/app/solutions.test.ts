import { describe, expect, it } from "vitest";
import type { Catalog, Mission } from "@/content";
import type { GradeResult } from "@/engine/grade";
import { recomputeXp, mergeProgress } from "@/app/merge";
import { applyRobust, applyRun } from "@/app/progress";
import { forfeited, revealKey, withReveals } from "@/app/solutions";
import { emptyProgress, type ProgressRec } from "@/app/store";
import { parseMarkdown } from "@/ui/Markdown";

const NOW = Date.UTC(2026, 9, 28, 10);
const catalog = { tracks: [], concepts: [], exercises: [] } as unknown as Catalog;
const chapter = (n: number) => ({ kind: "chapter", id: `ch${n}`, number: n, trackId: "booking" }) as unknown as Mission;
const drill = (id: string) => ({ kind: "drill", id, trackId: "booking" }) as unknown as Mission;
const result = (verdict: GradeResult["verdict"]) => ({ verdict, scenarioId: "s", scenarioVersion: 1, checks: [] }) as unknown as GradeResult;
const pass = (p: ProgressRec, m: Mission) => applyRun(p, m, undefined, result("passed"), NOW, "UTC", catalog);

describe("the points rule", () => {
  it("awards the usual points when the solution was not opened first", () => {
    const { progress, celebrations } = pass(emptyProgress("u"), drill("party-limits"));
    expect(progress.xp).toBe(40);
    expect(celebrations).toContainEqual(expect.objectContaining({ kind: "completed", xp: 40, forfeited: false }));
  });

  it("awards nothing after an unsolved reveal, but still completes the exercise", () => {
    const revealed = withReveals(emptyProgress("u"), [{ exerciseId: "drill:party-limits", at: NOW - 1000 }]);
    const { progress, celebrations } = pass(revealed, drill("party-limits"));
    expect(progress.drills["party-limits"].status).toBe("completed");
    expect(progress.xp).toBe(0);
    expect(celebrations).toContainEqual(expect.objectContaining({ kind: "completed", xp: 0, forfeited: true }));
  });

  it("a forfeited chapter still unlocks the next one, earns no robustness points, and other chapters are unaffected", () => {
    let p = withReveals(emptyProgress("u"), [{ exerciseId: "ch2", at: NOW }]);
    p = pass(p, chapter(1)).progress;
    p = pass(p, chapter(2)).progress;
    expect(p.chapters[2].status).toBe("completed");
    expect(p.xp).toBe(100);
    p = applyRobust(p, chapter(2), NOW).progress;
    expect(p.xp).toBe(100);
    expect(recomputeXp(p)).toBe(p.xp);
  });

  it("recomputing XP after a merge never restores forfeited points", () => {
    const solvedHere = pass(emptyProgress("u"), drill("party-limits")).progress;
    const revealedElsewhere = withReveals(emptyProgress("u"), [{ exerciseId: "drill:party-limits", at: NOW }]);
    const merged = mergeProgress(solvedHere, revealedElsewhere);
    expect(forfeited(merged, "drill:party-limits")).toBe(true);
    expect(merged.xp).toBe(0);
  });

  it("merging reveals keeps the first time and leaves progress untouched when nothing is new", () => {
    const p = withReveals(emptyProgress("u"), [{ exerciseId: "ch1", at: 5 }]);
    expect(p.milestones[revealKey("ch1")]).toBe(5);
    expect(withReveals(p, [{ exerciseId: "ch1", at: 9 }])).toBe(p);
  });
});

describe("editorial markdown", () => {
  it("reads headings, paragraphs, lists and code, and keeps markup as text", () => {
    const blocks = parseMarkdown(
      ["## Root cause", "The handler **charges** before it", "checks `seen`.", "", "- one", "- two", "", "```js", "if (seen) return;", "```", "<script>alert(1)</script>"].join("\n"),
    );
    expect(blocks).toEqual([
      { kind: "heading", level: 2, text: "Root cause" },
      { kind: "paragraph", text: "The handler **charges** before it checks `seen`." },
      { kind: "list", items: ["one", "two"] },
      { kind: "code", lang: "js", text: "if (seen) return;" },
      { kind: "paragraph", text: "<script>alert(1)</script>" },
    ]);
  });

  it("reads numbered steps, with code indented under a step", () => {
    const blocks = parseMarkdown(["## Steps", "1. In `src/reservations.js`, add", "   a capacity check.", "   ```js", "   if (taken + seats > slot.capacity) {", "     return { ok: false };", "   }", "   ```", "2. Run the scenario."].join("\n"));
    expect(blocks).toEqual([
      { kind: "heading", level: 2, text: "Steps" },
      { kind: "steps", start: 1, items: ["In `src/reservations.js`, add a capacity check."] },
      { kind: "code", lang: "js", text: "if (taken + seats > slot.capacity) {\n  return { ok: false };\n}" },
      { kind: "steps", start: 2, items: ["Run the scenario."] },
    ]);
  });
});
