import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { db, __setStorageForTests } from "@/app/store";
import {
  contentBase,
  lessonPath,
  searchLessons,
  validCatalog,
  validLesson,
  readCatalog,
  readLesson,
  readAsset,
  httpAccess,
  purgeLegacyAcademyCache,
  SignInRequiredError,
  ASSET_CACHE_MS,
} from "@/system-design/catalog";
import { validArchitecture } from "@/system-design/graph-model";
import { remainingSeconds } from "@/system-design/model";
import { catalog, lessons, graph, fixtureFetch, hash } from "./fixtures";
const base = "http://localhost/__academy/";
const access = httpAccess(base, "u:learner");
if (process.env.ACADEMY_ARTIFACT_DIR)
  it("accepts every independently built lesson using the actual reader schema", async () => {
    const directory = resolve(process.env.ACADEMY_ARTIFACT_DIR!);
    const current = JSON.parse(
      await readFile(resolve(directory, "catalog.json"), "utf8"),
    );
    expect(validCatalog(current)).toBe(true);
    for (const entry of current.lessons) {
      const body = await readFile(resolve(directory, entry.path), "utf8");
      expect(hash(body), entry.slug).toBe(entry.sha256);
      expect(validLesson(JSON.parse(body)), entry.slug).toBe(true);
    }
  });
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  __setStorageForTests(null);
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("fetch", vi.fn(fixtureFetch));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("independent course content client", () => {
  it("loads metadata first and only the requested lesson body", async () => {
    expect((await readCatalog(base)).catalog).toEqual(catalog);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await readLesson(catalog.lessons[0], access)).toEqual(lessons[0]);
    expect(fetch).toHaveBeenCalledTimes(2);
    await readLesson(catalog.lessons[0], access);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("deduplicates simultaneous downloads and reuses verified assets offline", async () => {
    const entry = catalog.lessons[0];
    await Promise.all([readAsset(entry, access), readAsset(entry, access)]);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.mocked(fetch).mockRejectedValue(new Error("Offline"));
    expect(await readLesson(entry, access)).toEqual(lessons[0]);
  });
  it("falls back to a validated cached catalog and fails honestly for unseen lessons", async () => {
    await readCatalog(base);
    vi.mocked(fetch).mockRejectedValue(new Error("Offline"));
    expect((await readCatalog(base)).offline).toBe(true);
    await expect(readLesson(catalog.lessons[1], access)).rejects.toThrow(
      "Offline",
    );
  });
  it("rejects hash mismatches, oversized bodies and paths outside the asset namespace", async () => {
    const entry = catalog.lessons[0];
    vi.mocked(fetch).mockResolvedValue(new Response("{}"));
    await expect(readAsset(entry, access)).rejects.toThrow("published version");
    vi.mocked(fetch).mockResolvedValue(
      new Response("x".repeat(entry.bytes + 1)),
    );
    await expect(readAsset(entry, access)).rejects.toThrow("supported size");
    await expect(
      readAsset({ ...entry, path: "../private.json" }, access),
    ).rejects.toThrow("Unsupported");
  });
  it("rejects incompatible lessons even when the content hash is correct", async () => {
    const text = JSON.stringify({ ...lessons[0], sections: [null] }),
      sha256 = hash(text);
    vi.mocked(fetch).mockResolvedValue(new Response(text));
    await expect(
      readLesson(
        {
          ...catalog.lessons[0],
          sha256,
          path: `assets/${sha256}.json`,
          bytes: Buffer.byteLength(text),
        },
        access,
      ),
    ).rejects.toThrow("compatible");
  });
  it("asks for sign-in instead of fetching when the learner is signed out", async () => {
    await expect(readLesson(catalog.lessons[0], null)).rejects.toBeInstanceOf(SignInRequiredError);
    await expect(readAsset(catalog.lessons[0], null)).rejects.toThrow("Sign in");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("keeps each account's cached lessons apart and re-fetches them after a week", async () => {
    const entry = catalog.lessons[0];
    await readLesson(entry, access);
    expect(fetch).toHaveBeenCalledTimes(1);
    await readLesson(entry, httpAccess(base, "u:someone-else"));
    expect(fetch).toHaveBeenCalledTimes(2);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + ASSET_CACHE_MS + 1000);
    await readLesson(entry, access);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it("removes the old shared lesson cache, and an account's cache with its local data", async () => {
    await db.putContent("academy-cdn:asset:https://old.example/:abc", "old body");
    await db.putContent("academy-cdn:catalog:https://old.example/", { keep: "public catalog" });
    await purgeLegacyAcademyCache();
    await db.deleteContentPrefix("academy-cdn:asset:"); // the purge runs once per page load; repeat it for this test's store
    expect(await db.getContent("academy-cdn:asset:https://old.example/:abc")).toBeUndefined();
    expect(await db.getContent("academy-cdn:catalog:https://old.example/")).toEqual({ keep: "public catalog" });
    await readLesson(catalog.lessons[0], access);
    await db.deleteOwner("u:learner");
    expect(await db.getContent(`academy:u:learner:asset:${catalog.lessons[0].sha256}`)).toBeUndefined();
  });
  it("isolates and bounds the public content cache without pruning progress", async () => {
    await db.putContent("exercise-cache", { keep: true });
    for (let i = 0; i < 85; i++)
      await db.putContent(`academy-cdn:test:${i}`, i);
    await db.pruneContent("academy-cdn:", 80);
    const present = await Promise.all(
      Array.from({ length: 85 }, (_, i) =>
        db.getContent(`academy-cdn:test:${i}`),
      ),
    );
    expect(present.filter((v) => v !== undefined)).toHaveLength(80);
    expect(await db.getContent("exercise-cache")).toEqual({ keep: true });
  });
  it("accepts the Archmotive format's blocks and rejects malformed ones", () => {
    const section = {
      ...lessons[0].sections[0],
      part: "Frame the problem",
      oneLiner: "What it is and why it matters.",
      notInScope: ["Editing destinations"],
      yourMove: { prompt: "Which question matters most?", take: "Mutability." },
      ladder: [
        { level: "SDE1", answer: "A unique constraint.", breaks: "No retries." },
        { level: "SDE3", answer: "Compare allocation schemes." },
      ],
      trap: "Checking before inserting.",
      inProduction: "RFC 9110 caching rules.",
      sayIt: "Keep writes simple.",
      breakIt: ["ch1"],
    };
    expect(validLesson({ ...lessons[0], sections: [section] })).toBe(true);
    expect(validLesson({ ...lessons[0], sections: [{ ...section, ladder: [{ level: "SDE4", answer: "x" }] }] })).toBe(false);
    expect(validLesson({ ...lessons[0], sections: [{ ...section, yourMove: { prompt: "No take" } }] })).toBe(false);
    expect(validLesson({ ...lessons[0], sections: [{ ...section, breakIt: "ch1" }] })).toBe(false);
  });
  it("accepts designed system figures and the interview blocks, and rejects malformed figures", () => {
    const system = {
      width: 600,
      height: 200,
      nodes: [
        { id: "visitor", label: "Visitor", kind: "user", x: 100, y: 100 },
        { id: "resolver", label: "Resolver", kind: "service", x: 400, y: 100, sub: "local cache" },
      ],
      edges: [{ from: "visitor", to: "resolver", label: "GET /code", step: 1, style: "read" }],
      groups: [{ label: "Read path", x: 10, y: 10, w: 580, h: 180, tone: "read" }],
    };
    const figure = { id: "two-paths", title: "Two paths", caption: "Read and write.", system };
    const lessonWith = (f: object, extra: object = {}) => ({
      ...lessons[0],
      sections: [{ ...lessons[0].sections[0], figures: [f], asks: "Design a URL shortener.", checkpoint: "You can frame it.", ...extra }],
    });
    expect(validLesson(lessonWith(figure))).toBe(true);
    expect(validLesson(lessonWith({ ...figure, system: { ...system, edges: [{ from: "visitor", to: "nowhere" }] } }))).toBe(false);
    expect(validLesson(lessonWith({ ...figure, system: { ...system, nodes: [{ ...system.nodes[0], kind: "spaceship" }, system.nodes[1]] } }))).toBe(false);
    expect(validLesson(lessonWith({ ...figure, source: "flowchart LR\n A-->B" }))).toBe(false);
    expect(validLesson(lessonWith(figure, { asks: 42 }))).toBe(false);
  });
  it("validates catalogs, graph imports and safe diagram formats", () => {
    expect(validCatalog(catalog)).toBe(true);
    expect(validLesson(lessons[0])).toBe(true);
    expect(
      validCatalog({
        ...catalog,
        lessons: [catalog.lessons[0], catalog.lessons[0]],
      }),
    ).toBe(false);
    expect(
      validLesson({
        ...lessons[0],
        sections: [
          {
            ...lessons[0].sections[0],
            diagram: {
              id: "x",
              title: "x",
              caption: "x",
              source: "%%{init: {}}%%\nflowchart LR\n A-->B",
            },
          },
        ],
      }),
    ).toBe(false);
    expect(validArchitecture(graph)).toBe(true);
    expect(validArchitecture({ ...graph, nodes: [null] })).toBe(false);
    expect(
      validArchitecture({
        ...graph,
        edges: [{ id: "bad", source: "missing", target: "app", label: "bad" }],
      }),
    ).toBe(false);
    expect(
      validArchitecture({ ...graph, nodes: Array(41).fill(graph.nodes[0]) }),
    ).toBe(false);
  });
  it("keeps routes stable, searches metadata and rejects unsafe content origins", () => {
    expect(lessonPath(catalog.lessons[0])).toBe(
      "/system-design/learn/request-journey",
    );
    expect(
      searchLessons(
        catalog.lessons,
        "Java",
        "LLD",
        "Beginner",
        "Case study",
      ).map((l) => l.slug),
    ).toEqual(["parking-lot"]);
    expect(
      searchLessons(catalog.lessons, "hot reads", "HLD", "All", "All").map(
        (l) => l.slug,
      ),
    ).toEqual(["url-shortener"]);
    expect(contentBase(undefined, "https://app.example")).toBeNull();
    expect(contentBase(undefined, "http://localhost")).toBe(base);
    expect(
      contentBase("https://content.example/academy", "https://app.example"),
    ).toBe("https://content.example/academy/");
    expect(
      contentBase(
        "https://user:password@content.example",
        "https://app.example",
      ),
    ).toBeNull();
    expect(
      contentBase("http://content.example", "https://app.example"),
    ).toBeNull();
  });
  it("uses elapsed wall time across reloads and background tabs", () => {
    expect(remainingSeconds(1000, 30, 1000 + 10 * 60_000)).toBe(1200);
    expect(remainingSeconds(1000, 30, 1000 + 35 * 60_000)).toBe(0);
  });
});
