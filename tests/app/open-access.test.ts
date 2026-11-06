// @vitest-environment jsdom
// The site's side of open access (migration 0021): it reads the owner's switch once, treats anything
// it cannot read as off, and while the switch is on stops drawing locks without hiding that the
// content is Premium. The database tests (tests/db/open-access.test.ts) cover what actually opens.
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

/** Answers PostgREST: the switch as given (or an error status), and an empty list for everything else. */
function serve(flag: boolean | number) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      calls.push(url);
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
      if (url.includes("/rest/v1/site_flags")) return typeof flag === "number" ? json({ code: "PGRST205", message: "missing" }, flag) : json([{ enabled: flag }]);
      return json([]);
    }),
  );
  return calls;
}

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "sb_publishable_test");
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal("crypto", webcrypto);
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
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

describe("reading the switch", () => {
  it("is on only when the row says so, and is read once per page load", async () => {
    const calls = serve(true);
    const { loadOpenAccess } = await import("@/app/openAccess");
    expect(await loadOpenAccess()).toBe(true);
    expect(await loadOpenAccess()).toBe(true);
    expect(calls.filter((u) => u.includes("site_flags"))).toHaveLength(1);
    expect(calls[0]).toContain("name=eq.open_access");
  });

  it("is off when the row says off", async () => {
    serve(false);
    const { loadOpenAccess } = await import("@/app/openAccess");
    expect(await loadOpenAccess()).toBe(false);
  });

  it("is off before the migration is applied, and asks again later", async () => {
    const calls = serve(404);
    const { loadOpenAccess } = await import("@/app/openAccess");
    expect(await loadOpenAccess()).toBe(false);
    expect(await loadOpenAccess()).toBe(false);
    expect(calls.filter((u) => u.includes("site_flags"))).toHaveLength(2);
  });

  it("is off without the online version, with no request", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    const calls = serve(true);
    const { loadOpenAccess } = await import("@/app/openAccess");
    expect(await loadOpenAccess()).toBe(false);
    expect(calls).toEqual([]);
  });
});

async function render(path: string, element: () => Promise<ReactNode>) {
  const { AppProvider } = await import("@/app/AppContext");
  const { AuthorizationProvider } = await import("@/authz/AuthorizationContext");
  const { ContentProvider } = await import("@/app/ContentContext");
  const page = await element();
  await act(async () =>
    root.render(h(AppProvider, null, h(AuthorizationProvider, null, h(ContentProvider, null, h(MemoryRouter, { initialEntries: [path] }, h(Routes, null, h(Route, { path, element: page }))))))),
  );
  await act(async () => new Promise((r) => setTimeout(r, 300)));
  const results = await axe.run(container, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  return results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id);
}

const VIP = { id: "drill:vip", kind: "drill", slug: "vip", title: "VIP lounge", summary: "A Premium incident.", minutes: 10, premium: true } as CatalogEntry;
const gate = async () => {
  const { ContentGate } = await import("@/ui/ContentGate");
  const { ContentUnavailableError } = await import("@/content/registry");
  return h(ContentGate, { entry: VIP, label: "Drill", back: { to: "/practice", text: "Back" }, error: new ContentUnavailableError("Sign in to open this problem.", "signin"), retry: () => {} });
};

describe("while the switch is on", () => {
  it("a Premium problem asks only for an account, and says it is free for now", async () => {
    serve(true);
    expect(await render("/m/vip", gate)).toEqual([]);
    expect(container.textContent).toContain("Free for now with an account");
    expect(container.textContent).toContain("Premium · free for now");
    expect(container.querySelector('a[href="/premium"]')).toBeNull();
    expect(container.textContent).not.toContain("🔒");
  });

  it("the Premium page keeps its passes and says Premium is free for now", async () => {
    serve(true);
    const page = async () => h((await import("@/pages/Premium")).Premium);
    expect(await render("/premium", page)).toEqual([]);
    expect(container.textContent).toContain("Premium is free for now");
    expect(container.querySelector("#plans")).not.toBeNull();
    expect(container.textContent).toContain("One-time payment. No auto-renewal.");
  });

  it("an Academy lesson card says free for now instead of a lock", async () => {
    serve(true);
    const badge = async () => h((await import("@/system-design/components/PremiumBadge")).PremiumBadge);
    await render("/system-design", badge);
    expect(container.textContent).toBe("Premium · free for now");
  });
});

describe("while the switch is off", () => {
  it("everything is locked exactly as before", async () => {
    serve(false);
    expect(await render("/m/vip", gate)).toEqual([]);
    expect(container.textContent).toContain("A Premium problem");
    expect(container.querySelector('a[href="/premium"]')).not.toBeNull();
    const badge = async () => h((await import("@/system-design/components/PremiumBadge")).PremiumBadge);
    await act(async () => root.unmount());
    root = createRoot(container);
    await render("/system-design", badge);
    expect(container.textContent).toBe("🔒 Premium");
  });
});
