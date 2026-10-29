// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import ArchitectureHero from "@/system-design/components/ArchitectureHero";
it("starts the explanatory scene automatically and cycles without playback controls", async () => {
  vi.useFakeTimers();
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const element = document.createElement("div"),
    root = createRoot(element);
  try {
    await act(async () => root.render(h(ArchitectureHero)));
    expect(element.querySelector("figure")?.getAttribute("data-phase")).toBe(
      "0",
    );
    expect(element.querySelectorAll("button")).toHaveLength(0);
    await act(async () => vi.advanceTimersByTime(6000));
    expect(element.querySelector("figure")?.getAttribute("data-phase")).toBe(
      "1",
    );
    expect(element.textContent).toContain("Keep the hot path short");
    await act(async () => vi.advanceTimersByTime(12000));
    expect(element.querySelector("figure")?.getAttribute("data-phase")).toBe(
      "0",
    );
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
  }
});
