import { describe, expect, it } from "vitest";
import { enabledProviders, needsSignIn, providerNames, safeReturnPath } from "@/app/auth";

describe("sign-in gate", () => {
  it("gates signed-out and expired users only when accounts are configured", () => {
    expect(needsSignIn({ cloud: true, signedIn: false, expired: false })).toBe(true);
    expect(needsSignIn({ cloud: true, signedIn: false, expired: true })).toBe(true);
    expect(needsSignIn({ cloud: true, signedIn: true, expired: false })).toBe(false);
    // A deployment without accounts runs local-only and never blocks anyone.
    expect(needsSignIn({ cloud: false, signedIn: false, expired: false })).toBe(false);
  });
});

describe("return path after sign-in", () => {
  it("keeps in-app paths, including query and hash", () => {
    expect(safeReturnPath("/m/ch3")).toBe("/m/ch3");
    expect(safeReturnPath("/m/drill:webhook-storm?seed=4211")).toBe("/m/drill:webhook-storm?seed=4211");
    expect(safeReturnPath("/settings#account")).toBe("/settings#account");
  });

  it.each([
    ["missing", null],
    ["empty", ""],
    ["absolute URL", "https://evil.example/phish"],
    ["protocol-relative", "//evil.example/phish"],
    ["backslash trick", "/\\evil.example"],
    ["javascript URL", "javascript:alert(1)"],
    ["control characters", "/m/ch1\nSet-Cookie: x"],
    ["callback loop", "/auth/callback?code=abc"],
    ["oversized", `/${"a".repeat(600)}`],
  ])("falls back to the dashboard for %s", (_label, raw) => {
    expect(safeReturnPath(raw)).toBe("/app");
  });
});

describe("sign-in providers", () => {
  it("offers the providers switched on in Supabase, Google first", () => {
    expect(enabledProviders({ external: { github: true, google: true, email: false } })).toEqual(["google", "github"]);
    expect(enabledProviders({ external: { github: true, google: false } })).toEqual(["github"]);
    expect(enabledProviders({ external: { google: true } })).toEqual(["google"]);
  });

  it("ignores providers the app does not support, and falls back to GitHub when settings are unknown", () => {
    expect(enabledProviders({ external: { github: true, discord: true, google: "yes" } })).toEqual(["github"]);
    expect(enabledProviders(null)).toEqual(["github"]);
    expect(enabledProviders({ external: {} })).toEqual(["github"]);
    expect(enabledProviders("not json")).toEqual(["github"]);
  });

  it("names providers for sentences", () => {
    expect(providerNames(["google", "github"])).toBe("Google or GitHub");
    expect(providerNames(["github"])).toBe("GitHub");
  });
});
