import { describe, expect, it } from "vitest";
import {
  GOOGLE_NONCE_KEY,
  GOOGLE_STATE_KEY,
  googleAuthorizeUrl,
  googleClientId,
  randomToken,
  readGoogleCallback,
  sha256Hex,
} from "@/app/googleSignIn";
import { safeReturnPath } from "@/app/auth";

const CLIENT = "123456789012-abcdefghijklmnop0123456789abcdef.apps.googleusercontent.com";

/** A tab's sessionStorage, reduced to the single-use `take` the callback reads with. */
function tab(entries: Record<string, string>) {
  const store = new Map(Object.entries(entries));
  return {
    store,
    take: (key: string) => {
      const v = store.get(key) ?? null;
      store.delete(key);
      return v;
    },
  };
}

describe("Google client ID", () => {
  it("accepts only a Google OAuth client ID", () => {
    expect(googleClientId(CLIENT)).toBe(CLIENT);
    expect(googleClientId(`  ${CLIENT}\n`)).toBe(CLIENT);
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["a project name", "archmotive"],
    ["a client secret", "GOCSPX-abcdefghijklmnop"],
    ["another domain", "123456789012-abc.apps.googleusercontent.com.evil.example"],
    ["a URL", "https://accounts.google.com/123456789012-abc.apps.googleusercontent.com"],
  ])("falls back to the Supabase flow for %s", (_label, raw) => {
    expect(googleClientId(raw)).toBeNull();
  });
});

describe("authorization request", () => {
  it("asks Google for an ID token returned to this site, bound to state and a hashed nonce", () => {
    const url = new URL(googleAuthorizeUrl({ clientId: CLIENT, origin: "https://archmotive.pages.dev", state: "s1", hashedNonce: "h1" }));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: CLIENT,
      redirect_uri: "https://archmotive.pages.dev/auth/google",
      response_type: "id_token",
      scope: "openid email profile",
      state: "s1",
      nonce: "h1",
      prompt: "select_account",
    });
  });

  it("uses fresh random values and the SHA-256 of the nonce", async () => {
    const a = randomToken();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(randomToken()).not.toBe(a);
    // Known vector: Supabase hashes the nonce we send it the same way and compares with the token's claim.
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("callback", () => {
  const started = () => tab({ [GOOGLE_STATE_KEY]: "state-1", [GOOGLE_NONCE_KEY]: "nonce-1" });

  it("returns the token and the original nonce when the state matches", () => {
    const t = started();
    expect(readGoogleCallback("#state=state-1&id_token=eyJ.payload.sig&authuser=0", t.take)).toEqual({
      ok: true,
      idToken: "eyJ.payload.sig",
      nonce: "nonce-1",
    });
  });

  it("is single-use: the same reply cannot be used twice in this tab", () => {
    const t = started();
    expect(readGoogleCallback("#state=state-1&id_token=tok", t.take).ok).toBe(true);
    expect(t.store.size).toBe(0);
    expect(readGoogleCallback("#state=state-1&id_token=tok", t.take).ok).toBe(false);
  });

  it("refuses a reply this tab did not ask for (login CSRF)", () => {
    const t = started();
    const reply = readGoogleCallback("#state=attacker&id_token=attacker-token", t.take);
    expect(reply).toEqual({ ok: false, error: expect.stringContaining("did not start in this tab") });
    // The attempt is spent, so a retry with the right state is also refused.
    expect(t.store.size).toBe(0);
  });

  it("refuses a reply when no sign-in was started", () => {
    expect(readGoogleCallback("#state=state-1&id_token=tok", tab({}).take).ok).toBe(false);
    expect(readGoogleCallback("#id_token=tok", tab({}).take).ok).toBe(false);
  });

  it("explains a cancelled sign-in and other Google errors, and clears the attempt", () => {
    const t = started();
    expect(readGoogleCallback("#error=access_denied&state=state-1", t.take)).toEqual({ ok: false, error: "You cancelled the Google sign-in." });
    expect(t.store.size).toBe(0);
    expect(readGoogleCallback("#error=invalid_request", started().take)).toEqual({ ok: false, error: "Google reported: invalid_request" });
  });

  it("refuses a reply without a token", () => {
    expect(readGoogleCallback("#state=state-1", started().take)).toEqual({ ok: false, error: expect.stringContaining("did not return a sign-in token") });
    expect(readGoogleCallback("", started().take).ok).toBe(false);
  });

  it("never returns to the callback page after sign-in", () => {
    expect(safeReturnPath("/auth/google#id_token=tok")).toBe("/app");
  });
});
