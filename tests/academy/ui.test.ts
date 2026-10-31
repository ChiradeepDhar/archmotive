// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, __setStorageForTests, workspaceKey } from "@/app/store";
import { readDocument } from "@/system-design/model";
import Academy from "@/system-design/Academy";
import { webcrypto } from "node:crypto";
import { fixtureFetch } from "./fixtures";
import axe from "axe-core";

const app = vi.hoisted(() => ({
  owner: "guest",
  ready: true,
  prefs: { theme: "light" },
}));
vi.mock("@/app/AppContext", () => ({ useApp: () => app }));
vi.mock("@/ui/useDarkTheme", () => ({ useDarkTheme: () => false }));
vi.mock("@/system-design/components/MermaidDiagram", () => ({
  default: ({ diagram }: { diagram: { title: string } }) =>
    h("figure", null, diagram.title),
}));
vi.mock("@/system-design/components/ArchitectureCanvas", () => ({
  default: ({ graph }: { graph: { nodes: unknown[] } }) =>
    h("div", { "data-testid": "graph" }, `${graph.nodes.length} components`),
}));
let root: Root, container: HTMLDivElement;
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  __setStorageForTests(null);
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("fetch", vi.fn(fixtureFetch));
  app.owner = "guest";
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
const wait = async (predicate: () => boolean) => {
  for (let i = 0; i < 80; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    if (predicate()) return;
  }
  throw new Error(
    `UI condition not reached: ${container.textContent?.slice(-500)}`,
  );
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
const button = (text: string) =>
  Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(text),
  )!;
const click = async (element: Element) => {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};
describe("academy navigation and learning interactions", () => {
  it("has no serious or critical accessibility violations on the hub and a lesson", async () => {
    for (const path of ["/system-design", "/system-design/learn/request-journey"]) {
      await open(path);
      const results = await axe.run(container, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
      const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
    }
  });
  it("opens the collapsible lesson outline and exposes interview explanations", async () => {
    await open("/system-design/learn/request-journey");
    await wait(() => !!container.querySelector(".sd-theory-question"));
    await click(button("Curriculum"));
    expect(container.querySelector(".sd-curriculum.is-open")).toBeTruthy();
    expect(container.querySelector('a[href="#interview-theory"]')).toBeTruthy();
    expect(container.querySelector(".sd-theory-answer")?.textContent).toContain(
      "Return the existing committed result",
    );
    expect(container.querySelector(".sd-theory-answer")?.textContent).toContain(
      "Common interview trap",
    );
  });
  it("opens its own hub with six sidebar sections and filters the published library", async () => {
    await open("/system-design?area=lld");
    expect(container.querySelectorAll(".sd-rail nav a")).toHaveLength(6);
    expect(container.querySelector(".sd-architecture-hero")).toBeTruthy();
    expect(container.querySelector(".sd-card-grid")?.textContent).toContain(
      "parking lot",
    );
    expect(container.querySelector(".sd-card-grid")?.textContent).not.toContain(
      "URL shortener",
    );
    const select = container.querySelector(
      ".sd-filters select",
    )! as HTMLSelectElement;
    await act(async () => {
      select.value = "Advanced";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).toContain("No lessons match");
    await click(button("Clear filters"));
    expect(container.querySelector(".sd-card-grid")?.textContent).toContain(
      "parking lot",
    );
  });
  it("saves a bookmark and completion only after a correct check, then restores it", async () => {
    await open("/system-design/learn/request-journey");
    await wait(() => !!container.querySelector('input[type="radio"]'));
    expect(button("Complete lesson").disabled).toBe(true);
    await click(button("Bookmark"));
    await wait(() => button("Bookmarked") !== undefined);
    await click(container.querySelectorAll('input[type="radio"]')[1]);
    await wait(() => !button("Complete lesson").disabled);
    await click(button("Complete lesson"));
    await wait(() => !!button("Lesson completed"));
    const saved = readDocument(
      (await db.getWorkspace(
        workspaceKey("guest", "academy", "lesson-request-journey"),
      ))!.files,
    );
    expect(saved.fields.completedAt.value).toBeGreaterThan(0);
    expect(saved.fields.bookmark.value).toBe(true);
    await act(async () => root.unmount());
    root = createRoot(container);
    await open("/system-design/learn/request-journey");
    await wait(() => !!button("Lesson completed"));
    expect(button("Bookmarked").getAttribute("aria-pressed")).toBe("true");
  });
  it("keeps prerequisite completion locked and changes the evolving architecture", async () => {
    await open("/system-design/hld/scale-from-zero");
    await wait(() => !!button("Next stage"));
    expect(container.textContent).toContain("Preview freely");
    expect(container.querySelector('[data-testid="graph"]')?.textContent).toBe(
      "2 components",
    );
    await click(button("Next stage"));
    await wait(
      () =>
        container.querySelector('[data-testid="graph"]')?.textContent ===
        "4 components",
    );
    expect(container.textContent).toContain("Give data its own home");
    await click(button("Bookmark"));
    await wait(() => !!button("Bookmarked"));
    expect(button("Complete lesson").disabled).toBe(true);
  });
  it("starts and finishes an interview with saved notes, snapshot and self-review", async () => {
    await open("/system-design/interview?problem=url-shortener");
    await wait(() => !!button("Begin interview"));
    await click(button("Begin interview"));
    await wait(() => !!container.querySelector(".sd-guided-panel"));
    expect(container.textContent).toContain("remaining");
    await click(button("Reveal a reasoning hint"));
    await click(button("Finish & self-review"));
    await wait(
      () => container.textContent?.includes("Self-review checklist") === true,
    );
    expect(container.textContent).toContain(
      "You finished and saved this attempt",
    );
    const saved = readDocument(
      (await db.getWorkspace(
        workspaceKey("guest", "academy", "interview-url-shortener"),
      ))!.files,
    );
    expect(saved.fields.draft.value).toBeNull();
    expect(saved.fields.history.value as unknown[]).toHaveLength(1);
    await click(button("Compare with the reference"));
    expect(container.textContent).toContain("An API with hot reads");
  });
  it("returns a useful empty state for unpublished or mismatched lesson routes", async () => {
    await open("/system-design/lld/url-shortener");
    expect(container.textContent).toContain("This lesson is not published");
  });
});
