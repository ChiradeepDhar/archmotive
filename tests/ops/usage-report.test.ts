// The nightly usage watch decides when to alert the owner: notice at 60% of a free-plan limit,
// urgent at 80%, and nothing below (scripts/ops/usage-report.mjs).
import { describe, expect, it } from "vitest";
import { FREE_PLAN, assess, limitsFrom, render, type Snapshot } from "../../scripts/ops/usage-report.mjs";

const snapshot = (over: Partial<Snapshot> = {}, analytics: Partial<Snapshot["analytics"]> = {}): Snapshot => ({
  measured_at: "2026-11-16T03:17:00Z", // 15.14 days into a 30-day month
  database_bytes: 60e6,
  learners: 12,
  largest_tables: [{ name: "public.workspaces", bytes: 2e6 }],
  accounts: { measured: 10, average_bytes: 40_000, largest_bytes: 300_000 },
  account_budget_bytes: 8 * 1024 * 1024,
  analytics: { today_events: 120, today_browsers: 30, month_events: 2_000, events_cap: 10_000, browsers_cap: 1_000, ...analytics },
  ...over,
});

describe("usage watch", () => {
  it("stays quiet well inside the free plan", () => {
    const r = assess(snapshot(), { artifactBytes: 50e6 });
    expect(r.level).toBe("ok");
    expect(r.checks.map((c) => c.id)).toEqual(["database", "function-calls", "largest-account", "github-storage"]);
    expect(r.checks.every((c) => c.level === "ok")).toBe(true);
  });

  it("gives notice from 60% and is urgent from 80%, titled by the worst limit", () => {
    expect(assess(snapshot({ database_bytes: 300e6 })).level).toBe("notice");
    const r = assess(snapshot({ database_bytes: 410e6 }), { artifactBytes: 320e6 });
    expect(r.level).toBe("urgent");
    expect(r.title).toBe("Usage alert: database size at 82% of the limit");
    expect(r.checks.find((c) => c.id === "github-storage")?.level).toBe("notice");
  });

  it("projects the month's Edge Function calls from visitor analytics so far", () => {
    // 200,000 events in 15.14 days of a 30-day month: about 396,000 by the end, 79% of 500,000.
    const r = assess(snapshot({}, { month_events: 200_000 }));
    expect(Math.round(r.projected / 1000)).toBe(396);
    expect(r.checks.find((c) => c.id === "function-calls")?.level).toBe("notice");
    // The first hours of a month count as one day, so an early spike does not explode the projection.
    const early = assess(snapshot({ measured_at: "2026-12-01T03:17:00Z" }, { month_events: 3_000 }));
    expect(early.projected).toBe(3_000 * 31);
  });

  it("warns when one learner nears their cloud budget, and skips the check before migration 0015", () => {
    const r = assess(snapshot({ accounts: { measured: 3, average_bytes: 1e6, largest_bytes: 7 * 1024 * 1024 } }));
    expect(r.checks.find((c) => c.id === "largest-account")?.level).toBe("urgent");
    expect(assess(snapshot({ account_budget_bytes: null })).checks.map((c) => c.id)).not.toContain("largest-account");
  });

  it("uses upgraded limits from repository variables", () => {
    const limits = limitsFrom({ USAGE_DB_LIMIT_MB: "8000", USAGE_FUNCTION_CALLS_MONTH: "2000000", USAGE_GITHUB_STORAGE_MB: "" });
    expect(limits).toEqual({ databaseBytes: 8000e6, functionCallsPerMonth: 2_000_000, githubStorageBytes: FREE_PLAN.githubStorageBytes });
    expect(assess(snapshot({ database_bytes: 410e6 }), { limits }).level).toBe("ok");
  });

  it("writes a report that mentions the owner only when there is something to act on", () => {
    const quiet = render(snapshot(), assess(snapshot()), { owner: "someone" });
    expect(quiet).toContain("<!-- usage-watch level=ok -->");
    expect(quiet).not.toContain("@someone");
    const loud = render(snapshot({ database_bytes: 450e6 }), assess(snapshot({ database_bytes: 450e6 })), { owner: "someone" });
    expect(loud).toContain("@someone");
    expect(loud).toContain("| Database size | 450.0 MB | 500.0 MB | 90% | **Urgent (80%+)** |");
    expect(loud).toContain("### What to do");
  });

  it("says when visitor analytics hit the daily cap, which is by design", () => {
    const capped = snapshot({}, { today_events: 10_000 });
    expect(render(capped, assess(capped))).toContain("cap reached: collection paused until midnight UTC, by design");
  });
});
