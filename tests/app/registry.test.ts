import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { createHash } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newQuickJSWASMModule, type QuickJSWASMModule } from "quickjs-emscripten";
import { __setStorageForTests } from "@/app/store";
import { runExercise } from "@/engine/exercise";
import { ContentUnavailableError, fileContent, fetchCatalog, cachedCatalog, loadMission, type ContentSource, type RegistryFile } from "@/content/registry";
import { SAMPLE_CODE, SAMPLE_SOLUTION, SAMPLE_STARTER } from "../fixtures/sample-exercise";

const kit = SAMPLE_CODE.modules["@kit"];
const KIT_HASH = createHash("sha256").update(kit).digest("hex");
const meta = { id: "sample.capacity", version: 1, title: "Two seats", requiredHandlers: ["reserve"], checks: [], covers: [], limitations: [] };

const exercise = (id: string, extra: Partial<RegistryFile["exercises"][number]> = {}): RegistryFile["exercises"][number] => ({
  id,
  trackId: "sample",
  kind: "drill",
  number: null,
  title: `Exercise ${id}`,
  summary: "Two seats, three requests.",
  focus: null,
  difficulty: 1,
  concepts: ["invariants"],
  minutes: 5,
  prerequisite: null,
  premium: false,
  position: 1,
  scenarioVersion: 1,
  kitHash: KIT_HASH,
  scenarioSource: SAMPLE_CODE.entry,
  body: {
    kind: "drill",
    id: id.replace("drill:", ""),
    title: `Exercise ${id}`,
    starter: SAMPLE_STARTER,
    scenario: meta as never,
    code: { judgeApi: 1, kit: { name: "sample", hash: KIT_HASH } },
  },
  ...extra,
});

const REGISTRY: RegistryFile = {
  judgeApi: 1,
  concepts: [{ id: "invariants", title: "Invariants and validation", summary: "Rules." }],
  tracks: [{ id: "sample", title: "Sample", company: null, summary: "A test track." }],
  modules: [{ hash: KIT_HASH, source: kit }],
  exercises: [exercise("drill:capacity"), exercise("drill:vip", { premium: true }), exercise("drill:future", { body: { ...exercise("drill:future").body, code: { judgeApi: 99, kit: { name: "sample", hash: KIT_HASH } } } })],
};

/** A source over the registry that counts requests and can drop premium content or the network. */
function source(opts: { tamperKit?: boolean; offline?: () => boolean } = {}) {
  const calls = { exercise: 0, module: 0 };
  const inner = fileContent(async () => REGISTRY, "test");
  const src: ContentSource = {
    name: "test",
    catalog: () => (opts.offline?.() ? Promise.reject(new TypeError("Failed to fetch")) : inner.catalog()),
    async exercise(id, revision) {
      calls.exercise++;
      if (opts.offline?.()) throw new TypeError("Failed to fetch");
      return id === "drill:vip" ? null : inner.exercise(id, revision); // row-level security hides premium bodies
    },
    async module(hash) {
      calls.module++;
      if (opts.offline?.()) throw new TypeError("Failed to fetch");
      return opts.tamperKit ? `${await inner.module(hash)}\nexports.evil = 1;` : inner.module(hash);
    },
  };
  return { src, calls };
}

let qjs: QuickJSWASMModule;
beforeAll(async () => {
  qjs = await newQuickJSWASMModule();
});
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  __setStorageForTests(null);
});

describe("content registry client", () => {
  it("maps the catalog with mission ids, slugs and scenario ids", async () => {
    const { src } = source();
    const cat = await fetchCatalog(src);
    expect(cat.exercises.map((e) => [e.id, e.slug, e.scenarioId, e.revision])).toEqual([
      ["drill:capacity", "capacity", "sample.capacity", 1],
      ["drill:vip", "vip", "sample.capacity", 1],
      ["drill:future", "future", "sample.capacity", 1],
    ]);
    expect(await cachedCatalog(src)).toEqual(cat);
  });

  it("loads a mission the judge can run, and serves it from the cache afterwards", async () => {
    const { src, calls } = source();
    const [entry] = (await fetchCatalog(src)).exercises;
    const mission = await loadMission(src, entry);
    expect(mission.code).toEqual({ judgeApi: 1, modules: { "@kit": kit }, entry: SAMPLE_CODE.entry });
    expect(mission.kind === "drill" && mission.starter).toEqual(SAMPLE_STARTER);
    expect(runExercise(qjs, SAMPLE_SOLUTION, mission.code, [2]).outcomes[0].result.verdict).toBe("passed");

    await loadMission(src, entry);
    expect(calls).toEqual({ exercise: 1, module: 1 });
  });

  it("works offline for anything opened before, and says so for anything new", async () => {
    let offline = false;
    const { src } = source({ offline: () => offline });
    const cat = await fetchCatalog(src);
    await loadMission(src, cat.exercises[0]);
    offline = true;
    await expect(loadMission(src, cat.exercises[0])).resolves.toMatchObject({ title: "Exercise drill:capacity" });
    const err = await loadMission(src, cat.exercises[2]).catch((e) => e);
    expect(err).toBeInstanceOf(ContentUnavailableError);
    expect(err.reason).toBe("offline");
  });

  it("explains a premium exercise instead of failing", async () => {
    const { src } = source();
    const vip = (await fetchCatalog(src)).exercises[1];
    await expect(loadMission(src, vip)).rejects.toMatchObject({ reason: "locked" });
  });

  it("asks for an update when content needs a newer judge", async () => {
    const { src } = source();
    const future = (await fetchCatalog(src)).exercises[2];
    await expect(loadMission(src, future)).rejects.toMatchObject({ reason: "update" });
  });

  it("refuses a kit that does not match its published hash, and does not cache it", async () => {
    const { src, calls } = source({ tamperKit: true });
    const [entry] = (await fetchCatalog(src)).exercises;
    await expect(loadMission(src, entry)).rejects.toMatchObject({ reason: "broken" });
    await expect(loadMission(src, entry)).rejects.toMatchObject({ reason: "broken" });
    expect(calls.module).toBe(2);
  });
});
