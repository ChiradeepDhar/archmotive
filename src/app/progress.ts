// Progression rules. Every number shown to the learner comes from these rules and their own runs.
import { CHAPTERS, CONCEPTS, CONCEPT_IDS, DRILLS, type Chapter, type Drill, type Mission } from "@/content";
import type { ConceptId } from "@/engine/scenario";
import type { GradeResult } from "@/engine/grade";
import type { ProgressRec, RunRec } from "./store";

export const dateKey = (ms: number, timeZone: string) => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
};

/** Monday-based week containing a YYYY-MM-DD key. */
export function weekKeys(key: string): string[] {
  const [y, m, d] = key.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  const offset = (base.getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(y, m - 1, d - offset + i)).toISOString().slice(0, 10));
}

export const XP_RULES = [
  { id: "chapter", label: "Complete a chapter", xp: 100 },
  { id: "drill", label: "Complete a daily drill", xp: 40 },
  { id: "fix", label: "First fix in a mission: a failing check now passes", xp: 10 },
  { id: "robust", label: "Pass a chapter under five seed variations", xp: 25 },
] as const;
const xpFor = (id: (typeof XP_RULES)[number]["id"]) => XP_RULES.find((r) => r.id === id)!.xp;

export const MILESTONES: Record<string, string> = {
  "first-run": "Ran your first scenario",
  "first-fix": "First fix: a failing check started passing",
  "first-chapter": "Completed your first chapter",
  anticipated: "Your code already handled a new situation",
  robust: "Passed a chapter under five seed variations",
  "three-days": "Practised on three days in one week",
  "track-complete": "Completed The Booking Service That Keeps Growing",
};

export type Celebration =
  | { kind: "fix"; checks: string[] }
  | { kind: "completed"; mission: Mission; xp: number; anticipated: boolean }
  | { kind: "milestone"; id: string; label: string };

export function isChapterUnlocked(p: ProgressRec, n: number) {
  return n === 1 || p.chapters[n - 1]?.status === "completed";
}

export function isDrillUnlocked(p: ProgressRec, d: Drill) {
  return p.chapters[d.prerequisite]?.status === "completed";
}

export function currentChapter(p: ProgressRec): Chapter | undefined {
  return CHAPTERS.find((c) => p.chapters[c.number]?.status !== "completed");
}

/** Applies a finished run to progress. Pure; returns the new record and what to celebrate. */
export function applyRun(
  prev: ProgressRec,
  mission: Mission,
  previousRun: RunRec | undefined,
  result: GradeResult,
  now: number,
  timeZone: string,
): { progress: ProgressRec; celebrations: Celebration[] } {
  const p: ProgressRec = structuredClone(prev);
  const out: Celebration[] = [];
  const milestone = (id: string) => {
    if (p.milestones[id]) return;
    p.milestones[id] = now;
    out.push({ kind: "milestone", id, label: MILESTONES[id] });
  };

  const today = dateKey(now, timeZone);
  if (!p.practiceDays.includes(today)) p.practiceDays = [...p.practiceDays, today].slice(-400);
  const week = new Set(weekKeys(today));
  if (p.practiceDays.filter((d) => week.has(d)).length >= 3) milestone("three-days");
  milestone("first-run");

  const missionKey = mission.kind === "chapter" ? mission.id : `drill:${mission.id}`;
  if (previousRun && previousRun.scenarioId === result.scenarioId && previousRun.scenarioVersion === result.scenarioVersion) {
    const before = new Map(previousRun.checks.map((c) => [c.id, c.status]));
    const fixed = result.checks.filter((c) => c.status === "passed" && before.get(c.id) === "failed").map((c) => c.title);
    if (fixed.length) {
      out.push({ kind: "fix", checks: fixed });
      if (!p.milestones[`fix:${missionKey}`]) {
        p.milestones[`fix:${missionKey}`] = now;
        p.xp += xpFor("fix");
      }
      milestone("first-fix");
    }
  }

  if (result.verdict === "passed") {
    if (mission.kind === "chapter") {
      const entry = p.chapters[mission.number] ?? { status: "in_progress", startedAt: now };
      if (entry.status !== "completed") {
        const anticipated = !previousRun && mission.number > 1;
        p.chapters[mission.number] = { ...entry, status: "completed", completedAt: now, anticipated };
        p.xp += xpFor("chapter");
        out.push({ kind: "completed", mission, xp: xpFor("chapter"), anticipated });
        milestone("first-chapter");
        if (anticipated) milestone("anticipated");
        if (CHAPTERS.every((c) => p.chapters[c.number]?.status === "completed")) milestone("track-complete");
      }
    } else {
      const entry = p.drills[mission.id] ?? { status: "in_progress", startedAt: now };
      if (entry.status !== "completed") {
        p.drills[mission.id] = { ...entry, status: "completed", completedAt: now };
        p.xp += xpFor("drill");
        out.push({ kind: "completed", mission, xp: xpFor("drill"), anticipated: false });
      }
    }
  }
  return { progress: p, celebrations: out };
}

export function applyRobust(prev: ProgressRec, chapter: Chapter, now: number): { progress: ProgressRec; awarded: boolean } {
  const key = `robust:${chapter.id}`;
  if (prev.milestones[key]) return { progress: prev, awarded: false };
  const p = structuredClone(prev);
  p.milestones[key] = now;
  p.xp += xpFor("robust");
  if (!p.milestones.robust) p.milestones.robust = now;
  return { progress: p, awarded: true };
}

// ------------------------------------------------------------ Observations and recommendations

export interface ConceptObservation {
  concept: ConceptId;
  title: string;
  passedIn: { scenarioId: string; title: string; at: number }[];
  lastResult?: { passed: boolean; at: number; scenarioId: string; title: string };
}

const scenarioTitle = (scenarioId: string) =>
  [...CHAPTERS, ...DRILLS].find((m) => m.scenario.id === scenarioId)?.title ?? scenarioId;

/** What the learner's runs actually demonstrated, per concept. Small samples, stated as such. */
export function observeConcepts(runs: RunRec[]): ConceptObservation[] {
  const sorted = [...runs].filter((r) => r.runStatus === "completed").sort((a, b) => a.createdAt - b.createdAt);
  return CONCEPT_IDS.map((concept) => {
    const passed = new Map<string, number>();
    let last: ConceptObservation["lastResult"];
    for (const r of sorted) {
      const relevant = r.checks.filter((c) => c.concepts.includes(concept));
      if (!relevant.length) continue;
      const ok = relevant.every((c) => c.status === "passed");
      if (ok && !passed.has(r.scenarioId)) passed.set(r.scenarioId, r.createdAt);
      last = { passed: ok, at: r.createdAt, scenarioId: r.scenarioId, title: scenarioTitle(r.scenarioId) };
    }
    return {
      concept,
      title: CONCEPTS[concept].title,
      passedIn: [...passed].map(([scenarioId, at]) => ({ scenarioId, at, title: scenarioTitle(scenarioId) })),
      lastResult: last,
    };
  });
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const dailySeed = (day: string, drillId: string) => (hash(`${day}:${drillId}`) % 99_991) + 1;

export interface Recommendation {
  drill: Drill;
  seed: number;
  reason: string;
}

/**
 * Today's drill. Rules, in order: follow up a concept whose latest check failed; revisit a concept
 * demonstrated only once, three or more days ago; otherwise rotate through unlocked drills.
 */
export function dailyRecommendation(p: ProgressRec, runs: RunRec[], now: number, timeZone: string): Recommendation | null {
  const day = dateKey(now, timeZone);
  const unlocked = DRILLS.filter((d) => isDrillUnlocked(p, d));
  if (!unlocked.length) return null;
  const obs = observeConcepts(runs);
  const pick = (pool: Drill[]) => pool[hash(day) % pool.length];

  const struggling = obs.filter((o) => o.lastResult && !o.lastResult.passed);
  for (const o of struggling) {
    const pool = unlocked.filter((d) => d.concepts.includes(o.concept) && d.scenario.id !== o.lastResult!.scenarioId);
    if (pool.length) {
      const drill = pick(pool);
      return { drill, seed: dailySeed(day, drill.id), reason: `Your latest ${o.title.toLowerCase()} check failed in "${o.lastResult!.title}". This drill practises the same idea in a different situation.` };
    }
  }
  const threeDays = 3 * 24 * 3600 * 1000;
  for (const o of obs) {
    if (o.passedIn.length === 1 && now - o.passedIn[0].at >= threeDays) {
      const pool = unlocked.filter((d) => d.concepts.includes(o.concept) && d.scenario.id !== o.passedIn[0].scenarioId);
      if (pool.length) {
        const drill = pick(pool);
        return { drill, seed: dailySeed(day, drill.id), reason: `You demonstrated ${o.title.toLowerCase()} once, in "${o.passedIn[0].title}". A revisit checks that it holds in a new case.` };
      }
    }
  }
  const fresh = unlocked.filter((d) => p.drills[d.id]?.status !== "completed");
  const drill = pick(fresh.length ? fresh : unlocked);
  return {
    drill,
    seed: dailySeed(day, drill.id),
    reason: fresh.length ? "Rotating through drills you have unlocked and not yet completed." : "You have completed every unlocked drill; today's variation uses new conditions.",
  };
}
