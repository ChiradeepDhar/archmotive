// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { db, __setStorageForTests, workspaceKey } from "@/app/store";
import { readDocument } from "@/system-design/model";
import Academy from "@/system-design/Academy";
import { pilotFetch } from "./pilot-fixtures";
vi.mock("@/app/AppContext", () => ({
  useApp: () => ({ owner: "guest", ready: true, prefs: { theme: "dark" } }),
}));
vi.mock("@/ui/useDarkTheme", () => ({ useDarkTheme: () => true }));
vi.mock("@/system-design/components/MermaidDiagram", () => ({
  default: () => h("figure", null, "Mermaid"),
}));
vi.mock("@/system-design/components/ArchitectureCanvas", () => ({
  default: ({ graph, title }: { graph: { nodes: unknown[] }; title: string }) =>
    h(
      "div",
      { "data-testid": "graph" },
      `${title}: ${graph.nodes.length} components`,
    ),
}));
let root: Root, container: HTMLDivElement;
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  __setStorageForTests(null);
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("fetch", vi.fn(pilotFetch));
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const wait = async (predicate: () => boolean) => {
  for (let i = 0; i < 100; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    if (predicate()) return;
  }
  throw new Error(container.textContent?.slice(-1500));
};
const open = async (path: string) => {
  await act(async () =>
    root.render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(
          Routes,
          null,
          h(Route, { path: "/system-design/*", element: h(Academy) }),
        ),
      ),
    ),
  );
  await wait(() => !!container.querySelector("h1"));
};
const click = async (el: Element) =>
  act(async () => {
    (el as HTMLElement).click();
  });
const button = (text: string) =>
  Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(text),
  )!;
it("finds hard variants, bookmarks canonical records and keeps planned actions unavailable", async () => {
  await open("/system-design?area=hld&level=SDE3&q=TinyURL");
  expect(container.querySelectorAll(".sd-problem-card")).toHaveLength(1);
  await click(container.querySelector(".sd-bookmark-icon")!);
  await wait(
    () =>
      container
        .querySelector(".sd-bookmark-icon")
        ?.getAttribute("aria-pressed") === "true",
  );
  const row = await db.getWorkspace(
    workspaceKey("guest", "academy", "lesson-url-shortener"),
  );
  expect(readDocument(row!.files).fields.bookmark.value).toBe(true);
  await click(button("Clear filters"));
  await click(
    container.querySelector('a[href="/system-design/problems/rate-limiter"]')!,
  );
  await wait(() => !!container.querySelector(".sd-reference-banner"));
  expect(container.textContent).toContain("authoring roadmap");
  expect(container.querySelector(".sd-reference-banner a")).toBeNull();
});
it("synchronizes transcript and graph, supports replay and saves position", async () => {
  await open("/system-design/hld/url-shortener?mode=expert");
  await wait(() => !!container.querySelector(".sd-transcript"));
  expect(container.querySelector(".sd-transcript")?.textContent).toContain(
    "One active owner",
  );
  await click(button("Next step"));
  await wait(
    () =>
      container
        .querySelector(".sd-transcript")
        ?.textContent?.includes("Reconcile") ?? false,
  );
  expect(container.querySelector(".sd-replay-canvas")?.textContent).toContain(
    "3 components",
  );
  expect(
    readDocument(
      (await db.getWorkspace(
        workspaceKey("guest", "academy", "lesson-url-shortener"),
      ))!.files,
    ).fields.walkthroughStep.value,
  ).toBe(1);
  await click(button("Replay from start"));
  expect(container.querySelector(".sd-transcript")?.textContent).toContain(
    "One active owner",
  );
  vi.useFakeTimers();
  await click(button("Play"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(14000);
  });
  expect(container.querySelector(".sd-transcript")?.textContent).toContain(
    "Reconcile",
  );
  await click(button("Pause"));
  vi.useRealTimers();
});
it("reveals conditional guided feedback and restores saved choices across a remount", async () => {
  await open("/system-design/interview?problem=url-shortener&mode=guided");
  await wait(() => !!container.querySelector(".sd-guided-experience"));
  await click(
    container.querySelector(".sd-guided-experience input[type=radio]")!,
  );
  await wait(
    () =>
      container
        .querySelector(".sd-guided-experience [role=status]")
        ?.textContent?.includes("Unsafe") ?? false,
  );
  await click(button("Show reference approach"));
  await wait(() => !!container.querySelector(".sd-guided-reference"));
  await act(async () => root.unmount());
  root = createRoot(container);
  await open("/system-design/interview?problem=url-shortener&mode=guided");
  await wait(() => !!container.querySelector(".sd-guided-reference"));
  expect(
    (
      container.querySelector(
        ".sd-guided-experience input[type=radio]",
      ) as HTMLInputElement
    ).checked,
  ).toBe(true);
  await click(button("Next decision"));
  await wait(
    () =>
      container.querySelector(".sd-guided-experience h2")?.textContent ===
      "Recover a timeout",
  );
  expect(container.querySelector(".sd-guided-reference")).toBeNull();
});
