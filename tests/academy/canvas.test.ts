// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ArchitectureCanvas from "@/system-design/components/ArchitectureCanvas";
import { graph as shortenerEvolved } from "./fixtures";
const theme = vi.hoisted(() => ({ dark: false }));
vi.mock("@/ui/useDarkTheme", () => ({ useDarkTheme: () => theme.dark }));
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
describe("interactive architecture canvas", () => {
  it("inspects component responsibilities, explains failures and responds to theme changes", async () => {
    await act(async () =>
      root.render(h(ArchitectureCanvas, { graph: shortenerEvolved })),
    );
    const inspector = container.querySelector(
      'select[aria-label="Inspect architecture component"]',
    ) as HTMLSelectElement;
    await act(async () => {
      inspector.value = "cache";
      inspector.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector(".sd-inspector")?.textContent).toContain(
      "Cold misses",
    );
    const failure = container.querySelector(
      ".sd-failure select",
    ) as HTMLSelectElement;
    await act(async () => {
      failure.value = "cache";
      failure.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector(".sd-failure")?.textContent).toContain(
      "Bound fallback concurrency",
    );
    expect(
      container.querySelector(".sd-node.is-failed")?.textContent,
    ).toContain("cache");
    theme.dark = true;
    await act(async () =>
      root.render(h(ArchitectureCanvas, { graph: shortenerEvolved })),
    );
    expect(container.querySelector(".react-flow.dark")).toBeTruthy();
    theme.dark = false;
  });
  it("supports adding and removing components through explicit buttons", async () => {
    const save = vi.fn();
    await act(async () =>
      root.render(
        h(ArchitectureCanvas, {
          graph: shortenerEvolved,
          editable: true,
          onSave: save,
        }),
      ),
    );
    const add = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Add component"),
    )!;
    await act(async () => add.click());
    expect(save).toHaveBeenCalled();
    expect(save.mock.calls.at(-1)![0].nodes.length).toBe(
      shortenerEvolved.nodes.length + 1,
    );
    const historyButton = (text: string) =>
      Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent === text,
      )!;
    await act(async () => historyButton("Undo").click());
    expect(save.mock.calls.at(-1)![0].nodes.length).toBe(
      shortenerEvolved.nodes.length,
    );
    await act(async () => historyButton("Redo").click());
    expect(save.mock.calls.at(-1)![0].nodes.length).toBe(
      shortenerEvolved.nodes.length + 1,
    );
    const remove = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Remove",
    )!;
    await act(async () => remove.click());
    expect(save.mock.calls.at(-1)![0].nodes.length).toBe(
      shortenerEvolved.nodes.length,
    );
  });
});
