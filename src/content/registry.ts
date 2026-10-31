// The content registry client. Exercises are fetched when opened and cached by revision; kits are
// cached by hash and verified against it. Both are immutable, so a cached copy never goes stale,
// reopening costs nothing, and anything opened once works offline.
import { supabase } from "@/app/supabase";
import { db } from "@/app/store";
import { JUDGE_API_VERSION } from "@/engine/judge-runtime";
import type { ScenarioMeta } from "@/engine/scenario";
import { LAB_RUNTIME_VERSION } from "@/engine/lab/types";
import { KATA_RUNTIME_VERSION, type KataBody } from "@/engine/kata/types";
import type { Catalog, CatalogEntry, Kata, Lab, Mission } from "./types";

export interface ExerciseRecord {
  id: string;
  revision: number;
  kitHash: string;
  scenarioSource: string;
  body: Record<string, unknown> & { scenario: ScenarioMeta; code: { judgeApi: number; kit: { name: string; hash: string } } };
}

export interface ContentSource {
  /** Separates cache entries of different sources (the registry, a local file in development). */
  readonly name: string;
  /** False for sources whose exercises can change without a new revision (a local development build). */
  readonly cacheable?: boolean;
  catalog(): Promise<Catalog>;
  /** null when the exercise revision does not exist or the caller may not read it (premium). */
  exercise(id: string, revision: number): Promise<ExerciseRecord | null>;
  module(hash: string): Promise<string>;
}

export type ContentProblem = "offline" | "locked" | "missing" | "update" | "broken";

export class ContentUnavailableError extends Error {
  constructor(
    message: string,
    readonly reason: ContentProblem,
  ) {
    super(message);
  }
}

// ------------------------------------------------------------------ sources

const CATALOG_COLUMNS =
  "id, track_id, kind, number, title, summary, focus, difficulty, level, concepts, minutes, prerequisite, premium, position, current_revision, scenario_id, scenario_version";
const PAGE = 1000; // PostgREST's default row limit per request

interface CatalogRow {
  id: string;
  track_id: string;
  kind: "chapter" | "drill" | "lab" | "kata";
  number: number | null;
  title: string;
  summary: string;
  focus: string | null;
  difficulty: number | null;
  level?: "sde1" | "sde2" | null;
  concepts: string[];
  minutes: number;
  prerequisite: number | null;
  premium: boolean;
  position: number;
  current_revision: number;
  scenario_id: string;
  scenario_version: number;
}

const slugOf = (id: string) => id.replace(/^(drill|lab|kata):/, "");

export const entryFromRow = (r: CatalogRow): CatalogEntry => ({
  id: r.id,
  slug: slugOf(r.id),
  trackId: r.track_id,
  kind: r.kind,
  number: r.number,
  title: r.title,
  summary: r.summary,
  focus: r.focus,
  difficulty: r.difficulty,
  level: r.level ?? null,
  concepts: r.concepts,
  minutes: r.minutes,
  prerequisite: r.prerequisite,
  premium: r.premium,
  position: r.position,
  revision: r.current_revision,
  scenarioId: r.scenario_id,
  scenarioVersion: r.scenario_version,
});

/** The production registry: Supabase, read with the public key under row-level security. */
export function supabaseContent(): ContentSource | null {
  const sb = supabase();
  if (!sb) return null;
  const check = <T>(r: { data: T | null; error: { message: string } | null }): T => {
    if (r.error) throw new Error(r.error.message);
    return r.data as T;
  };
  return {
    name: "registry",
    async catalog() {
      const rows: CatalogRow[] = [];
      for (let from = 0; ; from += PAGE) {
        const page = check(await sb.from("exercises").select(CATALOG_COLUMNS).order("position").order("id").range(from, from + PAGE - 1)) as CatalogRow[];
        rows.push(...page);
        if (page.length < PAGE) break;
      }
      const [tracks, concepts] = await Promise.all([
        sb.from("tracks").select("id, title, company, summary").order("position"),
        sb.from("concepts").select("id, title, summary").order("position"),
      ]);
      return { tracks: check(tracks), concepts: check(concepts), exercises: rows.filter((r) => r.current_revision).map(entryFromRow) };
    },
    async exercise(id, revision) {
      const r = check(
        await sb.from("exercise_versions").select("exercise_id, revision, kit_hash, body, scenario_source").eq("exercise_id", id).eq("revision", revision).maybeSingle(),
      ) as { exercise_id: string; revision: number; kit_hash: string; body: ExerciseRecord["body"]; scenario_source: string } | null;
      return r && { id: r.exercise_id, revision: r.revision, kitHash: r.kit_hash, body: r.body, scenarioSource: r.scenario_source };
    },
    async module(hash) {
      return (check(await sb.from("content_modules").select("source").eq("hash", hash).single()) as { source: string }).source;
    },
  };
}

/** The registry file built by the content repository (dist/registry.json), minus answer keys. */
export interface RegistryFile {
  judgeApi: number;
  concepts: Catalog["concepts"];
  tracks: Catalog["tracks"];
  modules: { hash: string; source: string }[];
  exercises: {
    id: string;
    trackId: string;
    kind: "chapter" | "drill" | "lab" | "kata";
    level?: "sde1" | "sde2" | null;
    number: number | null;
    title: string;
    summary: string;
    focus: string | null;
    difficulty: number | null;
    concepts: string[];
    minutes: number;
    prerequisite: number | null;
    premium: boolean;
    position: number;
    scenarioVersion: number;
    kitHash: string;
    body: ExerciseRecord["body"];
    scenarioSource: string;
  }[];
}

/** Content from a registry file: development builds (VITE_CONTENT_SOURCE=local) and tests. */
export function fileContent(load: () => Promise<RegistryFile>, name = "local", cacheable = true): ContentSource {
  let file: Promise<RegistryFile> | null = null;
  const get = () => (file ??= load());
  return {
    name,
    cacheable,
    async catalog() {
      const f = await get();
      return {
        tracks: f.tracks,
        concepts: f.concepts,
        exercises: f.exercises.map((e) =>
          entryFromRow({ ...e, track_id: e.trackId, current_revision: 1, scenario_id: e.body.scenario.id, scenario_version: e.scenarioVersion }),
        ),
      };
    },
    async exercise(id, revision) {
      const e = (await get()).exercises.find((x) => x.id === id);
      return e && revision === 1 ? { id, revision, kitHash: e.kitHash, body: e.body, scenarioSource: e.scenarioSource } : null;
    },
    async module(hash) {
      const m = (await get()).modules.find((x) => x.hash === hash);
      if (!m) throw new Error(`Unknown module ${hash}`);
      return m.source;
    },
  };
}

const localContent = () =>
  fileContent(async () => {
    const r = await fetch("/__content/registry.json");
    if (!r.ok) throw new Error("No local registry. Run `npm test` in aftermerge-content first.");
    return r.json() as Promise<RegistryFile>;
  }, "local", false);

let override: ContentSource | null | undefined;
let configured: ContentSource | null | undefined;

/** The active source, or null when this build has no content configured. */
export function contentSource(): ContentSource | null {
  if (override !== undefined) return override;
  return (configured ??= import.meta.env.VITE_CONTENT_SOURCE === "local" ? localContent() : supabaseContent());
}

export function __setContentSourceForTests(s: ContentSource | null | undefined) {
  override = s;
}

// ------------------------------------------------------------------ cached loading

const isOffline = (e: unknown) => (typeof navigator !== "undefined" && navigator.onLine === false) || /fetch|network|load failed/i.test(String(e));

export const cachedCatalog = async (src: ContentSource) => db.getContent<Catalog>(`catalog:${src.name}`);

export async function fetchCatalog(src: ContentSource): Promise<Catalog> {
  const catalog = await src.catalog();
  await db.putContent(`catalog:${src.name}`, catalog);
  return catalog;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function loadModule(src: ContentSource, hash: string): Promise<string> {
  const key = `mod:${hash}`;
  const cached = await db.getContent<string>(key);
  if (cached !== undefined) return cached;
  const source = await src.module(hash);
  if ((await sha256(source)) !== hash) throw new ContentUnavailableError("The exercise code did not match its published fingerprint, so it was not run.", "broken");
  await db.putContent(key, source);
  return source;
}

/** Loads an exercise from the cache, or from the registry the first time it is opened. */
export async function loadMission(src: ContentSource, entry: CatalogEntry): Promise<Mission> {
  const key = `ex:${src.name}:${entry.id}@${entry.revision}`;
  try {
    let rec = src.cacheable === false ? undefined : await db.getContent<ExerciseRecord>(key);
    if (!rec) {
      const fetched = await src.exercise(entry.id, entry.revision);
      if (!fetched)
        throw entry.premium
          ? new ContentUnavailableError("This is a premium exercise.", "locked")
          : new ContentUnavailableError("This exercise is not available.", "missing");
      rec = fetched;
      if (src.cacheable !== false) await db.putContent(key, rec);
    }
    if (rec.body.code.judgeApi > JUDGE_API_VERSION)
      throw new ContentUnavailableError("This exercise needs a newer version of Archmotive. Reload the page to update.", "update");
    const kit = await loadModule(src, rec.kitHash);
    return toMission(entry, rec, kit);
  } catch (e) {
    if (e instanceof ContentUnavailableError) throw e;
    if (isOffline(e)) throw new ContentUnavailableError("You are offline, and this exercise has not been opened on this device before.", "offline");
    throw new ContentUnavailableError(`The exercise could not be loaded: ${e instanceof Error ? e.message : String(e)}`, "broken");
  }
}

export function toMission(entry: CatalogEntry, rec: ExerciseRecord, kitSource: string): Mission {
  const { code, ...body } = rec.body;
  return {
    ...(body as unknown as Omit<Mission, "code" | "trackId" | "revision" | "premium">),
    code: { judgeApi: code.judgeApi, modules: { "@kit": kitSource }, entry: rec.scenarioSource },
    trackId: entry.trackId,
    revision: rec.revision,
    premium: entry.premium,
  } as unknown as Mission;
}

/** Loads a kata: its prompt, class API, starters and visible scenarios (verified against their hash). */
export async function loadKata(src: ContentSource, entry: CatalogEntry): Promise<Kata> {
  const key = `ex:${src.name}:${entry.id}@${entry.revision}`;
  try {
    let rec = src.cacheable === false ? undefined : await db.getContent<ExerciseRecord>(key);
    if (!rec) {
      const fetched = await src.exercise(entry.id, entry.revision);
      if (!fetched) throw entry.premium ? new ContentUnavailableError("This is a premium kata.", "locked") : new ContentUnavailableError("This kata is not available.", "missing");
      rec = fetched;
      if (src.cacheable !== false) await db.putContent(key, rec);
    }
    if (rec.body.code.judgeApi > KATA_RUNTIME_VERSION) throw new ContentUnavailableError("This kata needs a newer version of Archmotive. Reload the page to update.", "update");
    const body = JSON.parse(await loadModule(src, rec.kitHash)) as KataBody;
    return { ...body, kind: "kata", id: entry.id, slug: entry.slug, minutes: entry.minutes, concepts: entry.concepts, trackId: entry.trackId, revision: rec.revision, premium: entry.premium };
  } catch (e) {
    if (e instanceof ContentUnavailableError) throw e;
    if (isOffline(e)) throw new ContentUnavailableError("You are offline, and this kata has not been opened on this device before.", "offline");
    throw new ContentUnavailableError(`The kata could not be loaded: ${e instanceof Error ? e.message : String(e)}`, "broken");
  }
}

export async function loadLab(src: ContentSource, entry: CatalogEntry): Promise<Lab> {
  const key = `ex:${src.name}:${entry.id}@${entry.revision}`;
  try {
    let rec = src.cacheable === false ? undefined : await db.getContent<ExerciseRecord>(key);
    if (!rec) {
      const fetched = await src.exercise(entry.id, entry.revision);
      if (!fetched) throw entry.premium ? new ContentUnavailableError("This is a premium lab.", "locked") : new ContentUnavailableError("This lab is not available.", "missing");
      rec = fetched;
      if (src.cacheable !== false) await db.putContent(key, rec);
    }
    if (rec.body.code.judgeApi > LAB_RUNTIME_VERSION) throw new ContentUnavailableError("This lab needs a newer version of Archmotive. Reload the page to update.", "update");
    const starting = JSON.parse(await loadModule(src, rec.kitHash)) as Record<string, string>;
    const { code: _code, scenario: _scenario, ...body } = rec.body as unknown as Record<string, unknown>;
    return { ...(body as unknown as Omit<Lab, "id" | "slug" | "starting" | "checksSource" | "trackId" | "revision" | "premium">), kind: "lab", id: entry.id, slug: entry.slug, starting, checksSource: rec.scenarioSource, trackId: entry.trackId, revision: rec.revision, premium: entry.premium };
  } catch (e) {
    if (e instanceof ContentUnavailableError) throw e;
    if (isOffline(e)) throw new ContentUnavailableError("You are offline, and this lab has not been opened on this device before.", "offline");
    throw new ContentUnavailableError(`The lab could not be loaded: ${e instanceof Error ? e.message : String(e)}`, "broken");
  }
}
