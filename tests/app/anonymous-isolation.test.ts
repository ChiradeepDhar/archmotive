// @vitest-environment jsdom
// Finding F04: an anonymous visit to the homepage must not reach the learner database. The app is
// rendered with accounts switched on and the real providers (as in src/main.tsx), and every
// network request is recorded. The catalog still loads as soon as a page actually reads it.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { webcrypto } from "node:crypto";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The animated scene is decoration; it makes no requests either way.
vi.mock("@/landing/SceneExperience", () => ({ SceneExperience: () => h("div", null, "scene"), default: () => h("div", null, "scene") }));

let root: Root;
let container: HTMLDivElement;
let requests: string[];

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "sb_publishable_test");
  vi.stubEnv("VITE_AUTH_PROVIDERS", "google,github");
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal("crypto", webcrypto);
  // jsdom has no matchMedia; the theme reads it.
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  requests = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      requests.push(String(input instanceof Request ? input.url : input));
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const settle = () => act(async () => new Promise((r) => setTimeout(r, 300)));

async function render(path: string, element: ReactNode) {
  const { AppProvider } = await import("@/app/AppContext");
  const { AuthorizationProvider } = await import("@/authz/AuthorizationContext");
  const { ContentProvider } = await import("@/app/ContentContext");
  await act(async () =>
    root.render(
      h(AppProvider, null, h(AuthorizationProvider, null, h(ContentProvider, null, h(MemoryRouter, { initialEntries: [path] }, h(Routes, null, h(Route, { path, element })))))),
    ),
  );
  await settle();
  await settle();
}

const backend = () => requests.filter((u) => u.includes("supabase.co"));

describe("anonymous traffic isolation", () => {
  it("renders the homepage without any Supabase request (REST, RPC, Auth or functions)", async () => {
    const { Landing } = await import("@/pages/Landing");
    await render("/", h(Landing));
    expect(container.textContent?.length).toBeGreaterThan(100);
    expect(backend()).toEqual([]);
  });

  it("still loads the catalog when a page reads it", async () => {
    const { useContent } = await import("@/app/ContentContext");
    function ListsExercises() {
      const { status } = useContent();
      return h("p", null, status);
    }
    await render("/practice", h(ListsExercises));
    expect(backend().some((u) => u.includes("/rest/v1/exercises"))).toBe(true);
  });
});
