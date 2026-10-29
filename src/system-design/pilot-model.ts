import type { DesignProblem, ProblemExperience, LessonSummary } from "./types";
import { validArchitecture } from "./graph-model";
const rec = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 12000): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;
const list = (v: unknown, max = 100): v is any[] =>
  Array.isArray(v) && v.length <= max;
const texts = (v: unknown, max = 100) =>
  list(v, max) && v.every((s) => str(s, 2000));
const unique = (v: { id: string }[]) =>
  v.every((x) => rec(x) && str(x.id, 100)) &&
  new Set(v.map((x) => x.id)).size === v.length;
const level = (v: unknown) => ["SDE1", "SDE2", "SDE3"].includes(String(v));
const id = (v: unknown) => str(v, 48) && /^[a-z0-9-]+$/.test(v);
export function validProblems(
  value: unknown,
  collections: unknown,
  lessons: LessonSummary[],
): value is DesignProblem[] {
  if (
    !list(value, 1000) ||
    !unique(value) ||
    !list(collections, 100) ||
    !collections.every(
      (c) =>
        rec(c) && id(c.id) && str(c.title, 150) && str(c.description, 1000),
    ) ||
    !unique(collections)
  )
    return false;
  const ids = new Set(value.map((p) => p?.id)),
    lessonIds = new Set(lessons.map((l) => l.slug)),
    collectionIds = new Set(collections.map((c) => c.id));
  return value.every(
    (p) =>
      rec(p) &&
      id(p.id) &&
      str(p.title, 180) &&
      str(p.summary, 1200) &&
      ["HLD", "LLD", "Hybrid"].includes(p.type) &&
      level(p.level) &&
      ["Beginner", "Intermediate", "Advanced"].includes(p.difficulty) &&
      str(p.domain, 100) &&
      Number.isInteger(p.minutes) &&
      p.minutes > 0 &&
      p.minutes <= 600 &&
      texts(p.concepts, 40) &&
      texts(p.aliases, 100) &&
      texts(p.prerequisites, 20) &&
      p.prerequisites.every((s: string) => lessonIds.has(s)) &&
      texts(p.related, 20) &&
      p.related.every((s: string) => ids.has(s) && s !== p.id) &&
      texts(p.collections, 30) &&
      p.collections.every((s: string) => collectionIds.has(s)) &&
      list(p.variants, 100) &&
      p.variants.length > 0 &&
      p.variants.every(
        (v) =>
          rec(v) &&
          id(v.id) &&
          str(v.title, 200) &&
          level(v.level) &&
          str(v.focus, 1500),
      ) &&
      unique(p.variants) &&
      ["planned", "reference", "lesson"].includes(p.status) &&
      (p.status === "planned" ? !p.lessonSlug : lessonIds.has(p.lessonSlug)),
  );
}
export function validExperience(x: unknown): x is ProblemExperience {
  if (
    !rec(x) ||
    x.version !== 1 ||
    !["prompt", "opening", "summary"].every((k) => str(x[k])) ||
    !texts(x.scope, 20) ||
    !texts(x.nonGoals, 20)
  )
    return false;
  if (
    !list(x.requirements, 20) ||
    !x.requirements.every(
      (r) => rec(r) && ["name", "target", "why"].every((k) => str(r[k])),
    )
  )
    return false;
  if (
    !list(x.clarifications, 30) ||
    !x.clarifications.every(
      (c) => rec(c) && ["question", "answer", "why"].every((k) => str(c[k])),
    )
  )
    return false;
  if (
    !rec(x.capacity) ||
    ![
      "users",
      "requests",
      "peak",
      "writePercent",
      "bytes",
      "retentionDays",
    ].every(
      (k) =>
        Number.isFinite(x.capacity[k]) &&
        x.capacity[k] >= 0 &&
        x.capacity[k] <= 1e12,
    ) ||
    x.capacity.writePercent > 100 ||
    !str(x.capacity.note)
  )
    return false;
  if (
    !list(x.snapshots, 30) ||
    x.snapshots.length < 2 ||
    !x.snapshots.every(
      (s) =>
        rec(s) &&
        id(s.id) &&
        str(s.title, 240) &&
        str(s.explanation) &&
        validArchitecture(s.graph),
    ) ||
    !unique(x.snapshots)
  )
    return false;
  const snapshots = new Set(x.snapshots.map((s) => s.id));
  if (
    !list(x.steps, 40) ||
    x.steps.length < 1 ||
    !unique(x.steps) ||
    !x.steps.every(
      (s) =>
        rec(s) &&
        id(s.id) &&
        [
          "title",
          "reasoning",
          "decision",
          "alternative",
          "tradeoff",
          "tip",
          "task",
          "hint",
        ].every((k) => str(s[k])) &&
        snapshots.has(s.snapshot) &&
        list(s.dialogue, 20) &&
        s.dialogue.length >= 2 &&
        s.dialogue.every(
          (d) =>
            rec(d) &&
            ["Interviewer", "Candidate"].includes(d.speaker) &&
            str(d.text),
        ) &&
        list(s.choices, 10) &&
        s.choices.length >= 2 &&
        s.choices.every((c) => rec(c) && str(c.label) && str(c.feedback)),
    )
  )
    return false;
  return (
    list(x.failures, 30) &&
    x.failures.length > 0 &&
    unique(x.failures) &&
    x.failures.every(
      (f) =>
        rec(f) &&
        id(f.id) &&
        ["title", "question", "hint", "answer"].every((k) => str(f[k])) &&
        snapshots.has(f.snapshot),
    ) &&
    list(x.decisions, 30) &&
    x.decisions.every(
      (d) =>
        rec(d) &&
        ["question", "choice", "alternative", "tradeoff"].every((k) =>
          str(d[k]),
        ),
    )
  );
}
export function capacityEstimate(v: ProblemExperience["capacity"]) {
  const daily = v.users * v.requests,
    writes = (daily * v.writePercent) / 100;
  return {
    daily,
    averageQps: daily / 86400,
    peakQps: (daily / 86400) * v.peak,
    writes,
    readWriteRatio: writes ? (daily - writes) / writes : null,
    storageGB: (writes * v.bytes * v.retentionDays) / 1e9,
    peakMBps: ((daily / 86400) * v.peak * v.bytes) / 1e6,
  };
}
export function problemMatches(
  p: DesignProblem,
  filters: Record<string, string>,
) {
  const search = [
    p.title,
    p.summary,
    p.domain,
    ...p.aliases,
    ...p.concepts,
    ...p.variants.map((v) => v.focus),
  ]
    .join(" ")
    .toLowerCase();
  return (
    (!filters.q || search.includes(filters.q.toLowerCase())) &&
    (!filters.level || p.variants.some((v) => v.level === filters.level)) &&
    (!filters.type ||
      p.type === filters.type ||
      (p.type === "Hybrid" && filters.type !== "Hybrid")) &&
    (!filters.difficulty || p.difficulty === filters.difficulty) &&
    (!filters.domain || p.domain === filters.domain) &&
    (!filters.collection || p.collections.includes(filters.collection)) &&
    (!filters.availability || p.status === filters.availability)
  );
}
export const problemProgressId = (p: DesignProblem) =>
  `lesson-${p.lessonSlug ?? p.id}`;
