import { describe, expect, it } from "vitest";
import { mergeProgress } from "@/app/merge";
import { applyLabResult } from "@/app/progress";
import { withReveals } from "@/app/solutions";
import { emptyProgress } from "@/app/store";
import { parseHttpFile } from "@/lab/http";

const NOW = Date.UTC(2026, 9, 28, 12);
const lab = { id: "lab:harbour-duplicate-confirmations", slug: "harbour-duplicate-confirmations" };

describe("lab progress", () => {
  it("a passing submission completes the lab once and earns its points", () => {
    const first = applyLabResult(emptyProgress("u"), lab, true, NOW, "UTC");
    expect(first.completed).toEqual({ xp: 150, forfeited: false });
    expect(first.progress.labs?.[lab.slug]?.status).toBe("completed");
    expect(first.progress.xp).toBe(150);
    const again = applyLabResult(first.progress, lab, true, NOW + 1000, "UTC");
    expect(again.completed).toBeNull();
    expect(again.progress.xp).toBe(150);
  });

  it("a failing submission records the attempt without completing", () => {
    const r = applyLabResult(emptyProgress("u"), lab, false, NOW, "UTC");
    expect(r.completed).toBeNull();
    expect(r.progress.labs?.[lab.slug]?.status).toBe("in_progress");
    expect(r.progress.xp).toBe(0);
  });

  it("opening the solution first means no points, and a merge never restores them", () => {
    const revealed = withReveals(emptyProgress("u"), [{ exerciseId: lab.id, at: NOW - 1 }]);
    const r = applyLabResult(revealed, lab, true, NOW, "UTC");
    expect(r.completed).toEqual({ xp: 0, forfeited: true });
    const solvedElsewhere = applyLabResult(emptyProgress("u"), lab, true, NOW, "UTC").progress;
    expect(mergeProgress(solvedElsewhere, revealed).xp).toBe(0);
  });

  it("merges lab progress from devices and from progress saved before labs existed", () => {
    const old = { ...emptyProgress("u"), labs: undefined };
    const merged = mergeProgress(old, applyLabResult(emptyProgress("u"), lab, true, NOW, "UTC").progress);
    expect(merged.labs?.[lab.slug]?.status).toBe("completed");
    expect(merged.xp).toBe(150);
  });
});

describe("sample requests (.http files)", () => {
  it("reads titles, methods, paths, headers and JSON bodies", () => {
    const text = ["### List sailings", "GET /sailings", "", "### Book", "POST /bookings", "Content-Type: application/json", "", '{ "adults": 2 }', "", "### Broken body", "POST /x", "", "not json"].join("\n");
    expect(parseHttpFile("samples/requests.http", text)).toEqual([
      { title: "List sailings", file: "samples/requests.http", request: { method: "GET", path: "/sailings", headers: {}, body: null }, bodyText: "" },
      { title: "Book", file: "samples/requests.http", request: { method: "POST", path: "/bookings", headers: { "content-type": "application/json" }, body: { adults: 2 } }, bodyText: '{ "adults": 2 }' },
      { title: "Broken body", file: "samples/requests.http", request: { method: "POST", path: "/x", headers: {}, body: "not json" }, bodyText: "not json" },
    ]);
  });
});
