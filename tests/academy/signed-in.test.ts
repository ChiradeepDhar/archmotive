// @vitest-environment jsdom
// Signed in, lessons are read through the database (academy_asset). The app re-renders often (sync
// status, progress), and must not reload or rebuild the open lesson each time: on 31 Oct a lesson
// page reloaded itself in a loop after sign-in, because the reader was rebuilt from an account object
// that was new on every render.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { __setStorageForTests } from "@/app/store";
import Academy from "@/system-design/Academy";
import { assets, catalog, fixtureFetch } from "./fixtures";

const rpc = vi.hoisted(() => vi.fn());
// Like the real AppContext before the fix: a new account object every time the context is read.
vi.mock("@/app/AppContext", () => ({
  useApp: () => ({ owner: "user:u1", ready: true, cloud: true, prefs: { theme: "light" }, account: { id: "u1", name: "Learner" } }),
}));
vi.mock("@/app/supabase", () => ({ supabase: () => ({ rpc }) }));
vi.mock("@/ui/useDarkTheme", () => ({ useDarkTheme: () => false }));
vi.mock("@/system-design/components/MermaidDiagram", () => ({ default: () => h("figure") }));
vi.mock("@/system-design/components/ArchitectureCanvas", () => ({ default: () => h("div") }));

let root: Root, container: HTMLDivElement;
const tree = () =>
  h(MemoryRouter, { initialEntries: ["/system-design/learn/request-journey"] }, h(Routes, null, h(Route, { path: "/system-design/*", element: h(Academy) })));
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  __setStorageForTests(null);
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("fetch", vi.fn(fixtureFetch));
  const bySha = new Map(catalog.lessons.map((l) => [l.sha256, assets.get(l.path)!]));
  rpc.mockReset();
  rpc.mockImplementation(async (_fn: string, args: { p_sha256: string }) => ({ data: bySha.get(args.p_sha256) ?? null, error: null }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("keeps the open lesson in place while the app re-renders after sign-in", async () => {
  await act(async () => root.render(tree()));
  for (let i = 0; i < 80 && !container.querySelector(".sd-theory-question"); i++) await settle();
  const question = container.querySelector(".sd-theory-question");
  expect(question, container.textContent?.slice(-300)).toBeTruthy();
  expect(rpc).toHaveBeenCalledTimes(1);

  // Sync status, progress and the like re-render the app many times a minute.
  for (let i = 0; i < 5; i++) {
    await act(async () => root.render(tree()));
    await settle();
  }

  expect(question!.isConnected).toBe(true); // the same elements: nothing was torn down and rebuilt
  expect(rpc).toHaveBeenCalledTimes(1);
});
