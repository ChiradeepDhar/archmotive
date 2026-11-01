// @vitest-environment jsdom
// Automated accessibility checks (axe-core) on the main public and account pages, rendered with the
// real providers. Colour contrast needs real layout, so it is checked in the browser, not here.
// Fails on any serious or critical violation: missing names or labels, invalid ARIA, duplicate ids.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import axe from "axe-core";
import { webcrypto } from "node:crypto";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogEntry } from "@/content";

vi.mock("@/landing/SceneExperience", () => ({ SceneExperience: () => h("div", null, "scene"), default: () => h("div", null, "scene") }));

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "sb_publishable_test");
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal("crypto", webcrypto);
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  vi.stubGlobal("fetch", vi.fn(async () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } })));
  container = document.createElement("main");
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

async function check(path: string, element: ReactNode) {
  const { AppProvider } = await import("@/app/AppContext");
  const { AuthorizationProvider } = await import("@/authz/AuthorizationContext");
  const { ContentProvider } = await import("@/app/ContentContext");
  await act(async () =>
    root.render(h(AppProvider, null, h(AuthorizationProvider, null, h(ContentProvider, null, h(MemoryRouter, { initialEntries: [path] }, h(Routes, null, h(Route, { path, element }))))))),
  );
  await act(async () => new Promise((r) => setTimeout(r, 300)));
  const results = await axe.run(container, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  return results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`);
}

describe("accessibility (axe-core)", () => {
  it("homepage", async () => {
    const { Landing } = await import("@/pages/Landing");
    expect(await check("/", h(Landing))).toEqual([]);
  });
  it("settings", async () => {
    const { Settings } = await import("@/pages/Settings");
    expect(await check("/settings", h(Settings))).toEqual([]);
  });
  it("premium", async () => {
    const { Premium } = await import("@/pages/Premium");
    expect(await check("/premium", h(Premium))).toEqual([]);
  });
  it("privacy", async () => {
    const { Privacy } = await import("@/pages/Privacy");
    expect(await check("/privacy", h(Privacy))).toEqual([]);
  });
  it("practice", async () => {
    const { Practice } = await import("@/pages/Practice");
    expect(await check("/practice", h(Practice))).toEqual([]);
  });
  it.each([
    ["locked", "Unlock this problem with Premium"],
    ["signin", "Sign in to open it"],
    ["limit", "fair-use allowance"],
  ] as const)("a problem that cannot open: %s", async (reason, text) => {
    const { ContentGate } = await import("@/ui/ContentGate");
    const { ContentUnavailableError, fairUseMessage } = await import("@/content/registry");
    const entry = { id: "drill:vip", kind: "drill", slug: "vip", title: "VIP lounge", summary: "A Premium incident.", minutes: 10, premium: true } as CatalogEntry;
    const message = reason === "limit" ? fairUseMessage("retry_after=3600") : reason === "signin" ? "Sign in to open this problem. It is free." : "This is a Premium problem.";
    const gate = h(ContentGate, { entry, label: "Drill", back: { to: "/practice", text: "Back" }, error: new ContentUnavailableError(message, reason), retry: () => {} });
    expect(await check("/m/vip", gate)).toEqual([]);
    expect(container.textContent).toContain(text);
    // A Premium problem points to the plans whether the visitor needs to sign in or to unlock it.
    expect(!!container.querySelector('a[href="/premium"]')).toBe(reason !== "limit");
  });
});
