// Google sign-in that returns to this site instead of Supabase's domain, so Google's account picker
// says "to continue to archmotive.pages.dev". Google's OpenID Connect endpoint sends a signed ID token
// back in the URL fragment (never sent to any server); Supabase then verifies its signature, issuer,
// audience (our client ID) and nonce before creating a session.
//
// - state: random per attempt, kept in this tab; a callback without the matching state is refused,
//   so another site cannot complete a sign-in in your browser.
// - nonce: random per attempt; Google embeds its SHA-256 in the token and Supabase checks it against
//   the original, so a token issued for another sign-in cannot be replayed here.
// Without VITE_GOOGLE_CLIENT_ID the app falls back to Supabase's standard redirect flow.

export const GOOGLE_CALLBACK_PATH = "/auth/google";
export const GOOGLE_STATE_KEY = "am.google.state";
export const GOOGLE_NONCE_KEY = "am.google.nonce";
const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";

/** The public OAuth client ID for this build, or null to use Supabase's redirect flow. */
export function googleClientId(raw = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined): string | null {
  const id = raw?.trim();
  return id && /^[0-9]{6,}-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(id) ? id : null;
}

export function randomToken(bytes = 32): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Google's authorization URL for one attempt. `hashedNonce` is the SHA-256 of the nonce kept locally. */
export function googleAuthorizeUrl(opts: { clientId: string; origin: string; state: string; hashedNonce: string }): string {
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: `${opts.origin}${GOOGLE_CALLBACK_PATH}`,
    response_type: "id_token",
    scope: "openid email profile",
    state: opts.state,
    nonce: opts.hashedNonce,
    prompt: "select_account",
  }).toString();
  return url.toString();
}

export type GoogleCallback = { ok: true; idToken: string; nonce: string } | { ok: false; error: string };

/**
 * Reads Google's reply from the URL fragment. The stored state and nonce are single-use: they are
 * removed whatever the outcome, so a callback can never be replayed in this tab.
 */
export function readGoogleCallback(fragment: string, take: (key: string) => string | null): GoogleCallback {
  const p = new URLSearchParams(fragment.replace(/^#/, ""));
  const expected = take(GOOGLE_STATE_KEY);
  const nonce = take(GOOGLE_NONCE_KEY);
  const error = p.get("error");
  if (error) return { ok: false, error: error === "access_denied" ? "You cancelled the Google sign-in." : `Google reported: ${error}` };
  if (!expected || p.get("state") !== expected) return { ok: false, error: "This sign-in link did not start in this tab, so it was ignored. Please try again." };
  const idToken = p.get("id_token");
  if (!idToken || !nonce) return { ok: false, error: "Google did not return a sign-in token. Please try again." };
  return { ok: true, idToken, nonce };
}
