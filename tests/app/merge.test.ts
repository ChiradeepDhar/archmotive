import { describe, expect, it } from "vitest";
import { mergeProgress, planGuestMigration, recomputeXp } from "@/app/merge";
import { emptyProgress, type OwnerData, type ProgressRec, type WorkspaceRec } from "@/app/store";

const ACC = "u:acc";
const T = Date.UTC(2026, 9, 27, 10);

const ws = (owner: string, key: string, src: string, updatedAt = T): WorkspaceRec => ({
  key: `${owner}|${key}`,
  owner,
  kind: key === "project" ? "project" : "drill",
  drillId: key.startsWith("drill:") ? key.slice(6) : undefined,
  files: { "src/reservations.js": src },
  seed: 1,
  updatedAt,
});

const progress = (owner: string, patch: Partial<ProgressRec>): ProgressRec => ({ ...emptyProgress(owner), ...patch });

describe("mergeProgress", () => {
  const a = progress(ACC, {
    chapters: { 1: { status: "completed", startedAt: 10, completedAt: 20 }, 2: { status: "in_progress", startedAt: 30 } },
    milestones: { "first-run": 11, "fix:ch1": 15 },
    practiceDays: ["2026-10-25"],
    xp: 110,
  });
  const b = progress("guest", {
    chapters: { 1: { status: "in_progress", startedAt: 5 }, 2: { status: "completed", startedAt: 25, completedAt: 40, anticipated: true } },
    drills: { "webhook-storm": { status: "completed", startedAt: 50, completedAt: 60 } },
    milestones: { "first-run": 6, "robust:ch2": 70 },
    practiceDays: ["2026-10-25", "2026-10-26"],
    xp: 165,
  });

  it("keeps every completion and the earliest timestamps", () => {
    const m = mergeProgress(a, b);
    expect(m.chapters[1]).toEqual({ status: "completed", startedAt: 5, completedAt: 20 });
    expect(m.chapters[2]).toEqual({ status: "completed", startedAt: 25, completedAt: 40, anticipated: true });
    expect(m.drills["webhook-storm"].status).toBe("completed");
    expect(m.milestones["first-run"]).toBe(6);
    expect(m.practiceDays).toEqual(["2026-10-25", "2026-10-26"]);
  });

  it("recomputes XP from what was earned instead of adding totals", () => {
    const m = mergeProgress(a, b);
    // 2 chapters x 100 + 1 drill x 40 + 1 fix x 10 + 1 robust x 25
    expect(m.xp).toBe(275);
    expect(recomputeXp(m)).toBe(m.xp);
  });

  it("is order-independent and idempotent", () => {
    const ab = mergeProgress(a, b, ACC);
    const ba = mergeProgress(b, a, ACC);
    expect({ ...ab, updatedAt: 0 }).toEqual({ ...ba, updatedAt: 0 });
    expect({ ...mergeProgress(ab, ab), updatedAt: 0 }).toEqual({ ...ab, updatedAt: 0 });
  });
});

describe("planGuestMigration", () => {
  const guest: OwnerData = {
    workspaces: [ws("guest", "project", "guest code", T - 1000), ws("guest", "drill:webhook-storm", "drill code")],
    checkpoints: [{ id: "cp_g1abcdef", owner: "guest", workspaceKey: "guest|project", label: "Before fix", files: {}, auto: false, createdAt: 1 }],
    runs: [
      {
        id: "run_g1abcdef", owner: "guest", workspaceKey: "guest|project", missionId: "ch1", scenarioId: "booking.ch1", scenarioVersion: 1, seed: 1,
        runnerVersion: "v", createdAt: 1, verdict: "passed", runStatus: "completed", passed: 6, total: 6, checks: [],
      },
    ],
    progress: progress("guest", { chapters: { 1: { status: "completed", startedAt: 1, completedAt: 2 } }, xp: 100 }),
  };

  it("moves everything into an empty account and leaves nothing owned by guest", () => {
    const plan = planGuestMigration(guest, { workspaces: [], checkpoints: [], runs: [], progress: emptyProgress(ACC) }, ACC, T);
    expect(plan.workspaces.map((w) => w.key).sort()).toEqual([`${ACC}|drill:webhook-storm`, `${ACC}|project`]);
    expect(plan.workspaces.find((w) => w.key === `${ACC}|project`)!.files["src/reservations.js"]).toBe("guest code");
    const all = [...plan.workspaces, ...plan.checkpoints, ...plan.runs, plan.progress];
    expect(all.every((r) => r.owner === ACC)).toBe(true);
    expect(plan.checkpoints[0].workspaceKey).toBe(`${ACC}|project`);
    expect(plan.runs[0].workspaceKey).toBe(`${ACC}|project`);
    expect(plan.progress.chapters[1].status).toBe("completed");
  });

  it("never overwrites a project the account has worked on; saves guest code as a checkpoint", () => {
    const account: OwnerData = {
      workspaces: [ws(ACC, "project", "account code")],
      checkpoints: [],
      runs: [{ ...guest.runs[0], id: "run_acct0001", owner: ACC, workspaceKey: `${ACC}|project` }],
      progress: emptyProgress(ACC),
    };
    const plan = planGuestMigration(guest, account, ACC, T);
    expect(plan.workspaces.some((w) => w.key === `${ACC}|project`)).toBe(false);
    const saved = plan.checkpoints.find((c) => c.label.startsWith("Work from before signing in"));
    expect(saved?.files["src/reservations.js"]).toBe("guest code");
    expect(saved?.workspaceKey).toBe(`${ACC}|project`);
    expect(saved?.id).toMatch(/^cp_[a-z0-9]{6,40}$/);
    expect(plan.workspaces.map((w) => w.key)).toEqual([`${ACC}|drill:webhook-storm`]);
    expect(plan.summary.join(" ")).toMatch(/saved as a checkpoint/);
  });

  it("replaces an untouched account copy with the guest draft, keeping the copy as a checkpoint", () => {
    // Opening a mission while signed in creates a starter workspace; it has no runs.
    const account: OwnerData = { workspaces: [ws(ACC, "project", "starter code", T + 5)], checkpoints: [], runs: [], progress: emptyProgress(ACC) };
    const plan = planGuestMigration(guest, account, ACC, T);
    const project = plan.workspaces.find((w) => w.key === `${ACC}|project`);
    expect(project?.files["src/reservations.js"]).toBe("guest code");
    expect(project!.updatedAt).toBeGreaterThan(T + 5); // newer than the copy, so sync keeps it
    const kept = plan.checkpoints.find((c) => c.label === "Account copy before moving your earlier work");
    expect(kept?.files["src/reservations.js"]).toBe("starter code");
  });
});
