import { db } from "@/app/store";
import { validArchitecture } from "./graph-model";
import { validExperience, validProblems } from "./pilot-model";
import type { AcademyCatalog, CodeAsset, Lesson, LessonSummary } from "./types";

const HASH = /^[a-f0-9]{64}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const string = (value: unknown, max = 20000): value is string =>
  typeof value === "string" && value.length <= max;
const strings = (
  value: unknown,
  count = 100,
  length = 20000,
): value is string[] =>
  Array.isArray(value) &&
  value.length <= count &&
  value.every((v) => string(v, length));
export function validAsset(
  value: unknown,
  extension: "json" | "txt",
): value is Pick<CodeAsset, "path" | "sha256" | "bytes"> &
  Record<string, unknown> {
  return (
    record(value) &&
    string(value.sha256, 64) &&
    HASH.test(value.sha256) &&
    value.path === `assets/${value.sha256}.${extension}` &&
    Number.isInteger(value.bytes) &&
    Number(value.bytes) > 0 &&
    Number(value.bytes) <= (extension === "json" ? 768000 : 128000)
  );
}
function validMetadata(
  value: unknown,
): value is Pick<
  Lesson,
  | "slug"
  | "title"
  | "summary"
  | "track"
  | "type"
  | "level"
  | "minutes"
  | "tags"
  | "prerequisites"
  | "outcomes"
> &
  Record<string, unknown> {
  return (
    record(value) &&
    string(value.slug, 48) &&
    SLUG.test(value.slug) &&
    string(value.title, 180) &&
    string(value.summary, 1200) &&
    ["HLD", "LLD"].includes(String(value.track)) &&
    ["Foundation", "Case study"].includes(String(value.type)) &&
    ["Beginner", "Intermediate", "Advanced"].includes(String(value.level)) &&
    Number.isInteger(value.minutes) &&
    Number(value.minutes) > 0 &&
    strings(value.tags, 30, 120) &&
    strings(value.prerequisites, 20, 48) &&
    strings(value.outcomes, 20, 1000) &&
    (value.access === undefined || value.access === "free" || value.access === "premium") &&
    (value.practice === undefined || strings(value.practice, 20, 80))
  );
}
export function validCatalog(value: unknown): value is AcademyCatalog {
  if (
    !record(value) ||
    value.schemaVersion !== 1 ||
    !string(value.revision, 64) ||
    !HASH.test(value.revision) ||
    !Array.isArray(value.lessons) ||
    !value.lessons.length ||
    value.lessons.length > 1000 ||
    !Array.isArray(value.roadmap) ||
    value.roadmap.length > 1000
  )
    return false;
  if (
    !value.lessons.every(
      (l) =>
        validMetadata(l) &&
        validAsset(l, "json") &&
        (l.preview === undefined ||
          (record(l.preview) &&
            string(l.preview.title, 300) &&
            strings(l.preview.paragraphs, 4, 2000))) &&
        (l.outline === undefined || strings(l.outline, 100, 240)) &&
        Number.isInteger(l.questionCount) &&
        Number(l.questionCount) >= 0 &&
        Number.isInteger(l.wordCount) &&
        Number(l.wordCount) > 0,
    )
  )
    return false;
  const lessons = value.lessons as LessonSummary[];
  if (
    value.templates !== undefined &&
    (!Array.isArray(value.templates) ||
      value.templates.length > 100 ||
      !value.templates.every(
        (t) =>
          validAsset(t, "json") &&
          string(t.id, 48) &&
          SLUG.test(t.id) &&
          string(t.title, 200),
      ) ||
      new Set(value.templates.map((t) => t.id)).size !== value.templates.length)
  )
    return false;
  if (
    value.problems !== undefined &&
    !validProblems(value.problems, value.collections, lessons)
  )
    return false;
  const ids = new Set(lessons.map((l) => l.slug));
  if (
    ids.size !== lessons.length ||
    !lessons.every((l) => l.prerequisites.every((p) => ids.has(p)))
  )
    return false;
  if (
    !value.roadmap.every(
      (r) =>
        record(r) &&
        string(r.title, 200) &&
        ["HLD", "LLD"].includes(String(r.track)) &&
        ["Beginner", "Intermediate", "Advanced"].includes(String(r.level)) &&
        ["Foundation", "Case study"].includes(String(r.category)),
    )
  )
    return false;
  return true;
}
/** A Mermaid diagram of an allowed kind, without init directives (they could restyle or inject behaviour). */
function validDiagram(d: unknown): boolean {
  return (
    record(d) &&
    string(d.id, 80) &&
    string(d.title, 200) &&
    string(d.caption, 2000) &&
    (d.system !== undefined
      ? d.source === undefined && validSystemFigure(d.system)
      : string(d.source, 30000) &&
        /^(sequenceDiagram|classDiagram|erDiagram|stateDiagram-v2|flowchart)\b/.test(d.source.trim()) &&
        !d.source.includes("%%{"))
  );
}
const FIGURE_KINDS = ["user", "client", "edge", "service", "worker", "database", "cache", "queue", "store", "external", "observer"];
const PATH_STYLES = ["write", "read", "async", "fail", "plain"];
const GROUP_TONES = ["write", "read", "async", "data", "plain"];
const coordinate = (v: unknown, max: number) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
/** A designed figure: bounded size, unique node ids, and edges that only join existing nodes. */
function validSystemFigure(f: unknown): boolean {
  if (!record(f) || !coordinate(f.width, 1600) || !coordinate(f.height, 1600) || !Array.isArray(f.nodes) || !Array.isArray(f.edges))
    return false;
  const w = f.width as number;
  const h = f.height as number;
  const ids = new Set<string>();
  for (const n of f.nodes) {
    if (
      !record(n) ||
      !string(n.id, 40) ||
      !SLUG.test(n.id) ||
      ids.has(n.id) ||
      !string(n.label, 48) ||
      (n.sub !== undefined && !string(n.sub, 48)) ||
      !FIGURE_KINDS.includes(String(n.kind)) ||
      !coordinate(n.x, w) ||
      !coordinate(n.y, h)
    )
      return false;
    ids.add(n.id);
  }
  return (
    f.nodes.length > 0 &&
    f.nodes.length <= 30 &&
    f.edges.length <= 60 &&
    f.edges.every(
      (e) =>
        record(e) &&
        ids.has(String(e.from)) &&
        ids.has(String(e.to)) &&
        (e.label === undefined || string(e.label, 40)) &&
        (e.step === undefined || (Number.isInteger(e.step) && Number(e.step) >= 1 && Number(e.step) <= 40)) &&
        (e.style === undefined || PATH_STYLES.includes(String(e.style))) &&
        (e.bend === undefined || (typeof e.bend === "number" && Math.abs(e.bend) <= 300)),
    ) &&
    (f.groups === undefined ||
      (Array.isArray(f.groups) &&
        f.groups.length <= 10 &&
        f.groups.every(
          (g) =>
            record(g) &&
            string(g.label, 40) &&
            coordinate(g.x, w) &&
            coordinate(g.y, h) &&
            coordinate(g.w, w) &&
            coordinate(g.h, h) &&
            (g.tone === undefined || GROUP_TONES.includes(String(g.tone))),
        )))
  );
}
export function validLesson(value: unknown): value is Lesson {
  if (
    record(value) &&
    value.experience !== undefined &&
    !validExperience(value.experience)
  )
    return false;
  if (
    !validMetadata(value) ||
    !record(value) ||
    !Array.isArray(value.sections) ||
    !value.sections.length ||
    value.sections.length > 100 ||
    !Array.isArray(value.quiz) ||
    !value.quiz.length ||
    value.quiz.length > 50
  )
    return false;
  if (
    !value.sections.every(
      (s) =>
        record(s) &&
        string(s.id, 80) &&
        SLUG.test(s.id) &&
        string(s.title, 240) &&
        strings(s.paragraphs, 50) &&
        (!s.bullets || strings(s.bullets)) &&
        (!s.callout ||
          (record(s.callout) &&
            string(s.callout.title, 200) &&
            string(s.callout.text))) &&
        (s.part === undefined || string(s.part, 80)) &&
        (s.oneLiner === undefined || string(s.oneLiner, 600)) &&
        (s.asks === undefined || string(s.asks, 600)) &&
        (s.checkpoint === undefined || string(s.checkpoint, 600)) &&
        (s.notInScope === undefined || strings(s.notInScope, 12, 400)) &&
        (s.yourMove === undefined ||
          (record(s.yourMove) && string(s.yourMove.prompt, 800) && string(s.yourMove.take, 3000))) &&
        (s.ladder === undefined ||
          (Array.isArray(s.ladder) &&
            s.ladder.length <= 3 &&
            s.ladder.every(
              (r) =>
                record(r) &&
                ["SDE1", "SDE2", "SDE3"].includes(String(r.level)) &&
                string(r.answer, 3000) &&
                (r.title === undefined || string(r.title, 160)) &&
                (r.detail === undefined || strings(r.detail, 12, 3000)) &&
                (r.figure === undefined || validDiagram(r.figure)) &&
                (r.breaks === undefined || string(r.breaks, 1000)),
            ))) &&
        (s.trap === undefined || string(s.trap, 1500)) &&
        (s.inProduction === undefined || string(s.inProduction, 1500)) &&
        (s.sayIt === undefined || string(s.sayIt, 1000)) &&
        (s.breakIt === undefined || strings(s.breakIt, 6, 80)) &&
        (!s.code ||
          (record(s.code) &&
            string(s.code.language, 30) &&
            string(s.code.text, 50000))) &&
        (!s.table ||
          (record(s.table) &&
            strings(s.table.headers, 15, 200) &&
            Array.isArray(s.table.rows) &&
            s.table.rows.length <= 100 &&
            s.table.rows.every((row) => strings(row, 15, 2000)))) &&
        (!s.diagram || validDiagram(s.diagram)) &&
        (s.figures === undefined ||
          (Array.isArray(s.figures) && s.figures.length <= 12 && s.figures.every(validDiagram))),
    )
  )
    return false;
  if (
    !value.quiz.every(
      (q) =>
        record(q) &&
        string(q.id, 60) &&
        SLUG.test(q.id) &&
        string(q.prompt, 3000) &&
        strings(q.options, 10, 2000) &&
        Number.isInteger(q.answer) &&
        Number(q.answer) >= 0 &&
        Number(q.answer) < (q.options as string[]).length &&
        string(q.explanation, 5000),
    )
  )
    return false;
  for (const graph of [value.architecture, value.evolved].filter(Boolean))
    if (!validArchitecture(graph)) return false;
  if (
    value.stages &&
    (!Array.isArray(value.stages) ||
      value.stages.length > 30 ||
      !value.stages.every(
        (s) =>
          record(s) &&
          [s.title, s.pressure, s.change, s.benefit, s.cost, s.question].every(
            (v) => string(v, 6000),
          ) &&
          strings(s.added, 40, 100) &&
          validArchitecture(s.graph),
      ))
  )
    return false;
  if (
    value.examples &&
    (!Array.isArray(value.examples) ||
      value.examples.length > 30 ||
      !value.examples.every(
        (e) =>
          validAsset(e, "txt") &&
          record(e) &&
          string(e.name, 100) &&
          /^[A-Za-z0-9._-]+$/.test(e.name) &&
          string(e.language, 30),
      ))
  )
    return false;
  if (
    value.questions &&
    (!Array.isArray(value.questions) ||
      value.questions.length > 100 ||
      !value.questions.every(
        (q) =>
          record(q) &&
          string(q.id, 80) &&
          string(q.prompt, 3000) &&
          ["SDE1", "SDE2", "SDE3"].includes(String(q.level)) &&
          strings(q.answer, 20, 12000) &&
          string(q.followUp, 3000) &&
          string(q.trap, 3000),
      ))
  )
    return false;
  if (
    value.glossary &&
    (!Array.isArray(value.glossary) ||
      value.glossary.length > 100 ||
      !value.glossary.every(
        (g) => record(g) && string(g.term, 200) && string(g.definition, 3000),
      ))
  )
    return false;
  if (
    value.references &&
    (!Array.isArray(value.references) ||
      value.references.length > 30 ||
      !value.references.every(
        (r) =>
          record(r) &&
          string(r.title, 200) &&
          string(r.url, 2000) &&
          /^https:\/\//.test(r.url),
      ))
  )
    return false;
  return true;
}
export function contentBase(
  configured: string | undefined,
  origin: string,
): string | null {
  if (!configured?.trim())
    return /^(http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)/.test(origin)
      ? `${origin}/__academy/`
      : null;
  try {
    const url = new URL(configured, origin);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.protocol !== "https:" && url.origin !== origin)
    )
      return null;
    return `${url.href.replace(/\/+$/, "")}/`;
  } catch {
    return null;
  }
}
export const lessonPath = (
  lesson: Pick<LessonSummary, "type" | "track" | "slug">,
) =>
  `/system-design/${lesson.type === "Foundation" ? "learn" : lesson.track.toLowerCase()}/${lesson.slug}`;
export function searchLessons(
  lessons: LessonSummary[],
  query: string,
  track: string,
  level: string,
  type: string,
): LessonSummary[] {
  const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return lessons.filter(
    (l) =>
      (track === "All" || l.track === track) &&
      (level === "All" || l.level === level) &&
      (type === "All" || l.type === type) &&
      words.every((word) =>
        `${l.title} ${l.summary} ${l.tags.join(" ")}`
          .toLocaleLowerCase()
          .includes(word),
      ),
  );
}
async function fetchText(
  url: string,
  max: number,
  cache: RequestCache = "default",
): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache,
    });
    if (!response.ok || Number(response.headers.get("content-length")) > max)
      throw new Error("Course content could not be loaded.");
    if (!response.body) throw new Error("Course content is empty.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0,
      text = "";
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.length;
        if (bytes > max)
          throw new Error("Course content exceeds the supported size.");
        text += decoder.decode(chunk.value, { stream: true });
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return text + decoder.decode();
  } finally {
    clearTimeout(timeout);
  }
}
async function digest(text: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
async function cachePut(key: string, value: unknown, prefix = "academy-cdn:") {
  await db.putContent(key, value).catch(() => {});
  await db.pruneContent(prefix, 80).catch(() => {});
}

/** Full lessons, examples and templates need an account; previews do not. */
export class SignInRequiredError extends Error {
  constructor() {
    super("Sign in to read the full lesson.");
    this.name = "SignInRequiredError";
  }
}

/** A Premium lesson (by its latest release, migration 0019) opened without an entitlement. */
export class PremiumRequiredError extends Error {
  constructor() {
    super("This lesson is part of Premium.");
    this.name = "PremiumRequiredError";
  }
}

/**
 * How one account reads protected course content. In production this calls the database's
 * academy_asset() as the signed-in learner; a local build without accounts reads the dev server.
 * Cached bodies are kept per account, so one account never reads another's cache.
 */
export interface AssetAccess {
  owner: string;
  fetch: (asset: Pick<CodeAsset, "path" | "sha256" | "bytes">) => Promise<string>;
}

/** Local development only: bodies from the dev server, which serves the content repository's private build. */
export function httpAccess(base: string, owner: string): AssetAccess {
  return { owner, fetch: (asset) => fetchText(new URL(asset.path, base).href, asset.bytes) };
}

/** Cached bodies are re-fetched (and so re-authorised) after this long. */
export const ASSET_CACHE_MS = 7 * 24 * 60 * 60 * 1000;
const assetPrefix = (owner: string) => `academy:${owner}:asset:`;

let legacyPurged: Promise<void> | null = null;
/** Bodies cached before lessons became private were shared by every account on the device. */
export function purgeLegacyAcademyCache(): Promise<void> {
  legacyPurged ??= db.deleteContentPrefix("academy-cdn:asset:").catch(() => {});
  return legacyPurged;
}
export async function readCatalog(
  base: string,
  refresh = false,
): Promise<{ catalog: AcademyCatalog; offline: boolean }> {
  const key = `academy-cdn:catalog:${base}`;
  try {
    const value: unknown = JSON.parse(
      await fetchText(
        new URL("catalog.json", base).href,
        1_500_000,
        refresh ? "no-cache" : "default",
      ),
    );
    if (!validCatalog(value))
      throw new Error("This course catalog requires a compatible app update.");
    await cachePut(key, value);
    return { catalog: value, offline: false };
  } catch (error) {
    const cached = await db.getContent<unknown>(key).catch(() => undefined);
    if (validCatalog(cached)) return { catalog: cached, offline: true };
    throw error;
  }
}
const inFlight = new Map<string, Promise<string>>();
export async function readAsset(
  asset: Pick<CodeAsset, "path" | "sha256" | "bytes">,
  access: AssetAccess | null,
): Promise<string> {
  if (!validAsset(asset, asset.path.endsWith(".json") ? "json" : "txt"))
    throw new Error("Unsupported course asset.");
  if (!access) throw new SignInRequiredError();
  await purgeLegacyAcademyCache();
  const key = `${assetPrefix(access.owner)}${asset.sha256}`;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const load = (async () => {
    const cached = await db
      .getContent<{ body: string; at: number }>(key)
      .catch(() => undefined);
    if (
      cached &&
      typeof cached.body === "string" &&
      Date.now() - cached.at < ASSET_CACHE_MS &&
      (await digest(cached.body)) === asset.sha256
    )
      return cached.body;
    const text = await access.fetch(asset);
    if (new TextEncoder().encode(text).length > asset.bytes)
      throw new Error("Course content exceeds the supported size.");
    if ((await digest(text)) !== asset.sha256)
      throw new Error(
        "The downloaded lesson did not match its published version. Please retry.",
      );
    await cachePut(key, { body: text, at: Date.now() }, assetPrefix(access.owner));
    return text;
  })();
  inFlight.set(key, load);
  try {
    return await load;
  } finally {
    inFlight.delete(key);
  }
}
export async function readLesson(
  entry: LessonSummary,
  access: AssetAccess | null,
): Promise<Lesson> {
  const value: unknown = JSON.parse(await readAsset(entry, access));
  if (
    !validLesson(value) ||
    value.slug !== entry.slug ||
    value.track !== entry.track ||
    value.type !== entry.type
  )
    throw new Error("This lesson is not compatible with the current reader.");
  return value;
}
