// Sign-in gate rules. Signed-out visitors may read missions and type code (like LeetCode);
// running, saving and comparing need an account. This is a product rule, not a security
// control: learner code runs in the visitor's own browser either way, and data in the cloud
// is protected by row-level security on the server.

export type GateReason = "run" | "variations" | "checkpoint" | "restore" | "reset" | "compare" | "progress" | "coach" | "solution" | "lesson" | "open" | "expired";

export const GATE_COPY: Record<GateReason, { title: string; body: string }> = {
  run: { title: "Sign in to run your code", body: "Running a scenario, and the results that come with it, needs a free account." },
  variations: { title: "Sign in to try variations", body: "Seeded variations run your code several times; that needs a free account." },
  checkpoint: { title: "Sign in to save checkpoints", body: "Checkpoints are kept with your account so you can return to them on any device." },
  restore: { title: "Sign in to restore a checkpoint", body: "Restoring uses your saved history, which lives in your account." },
  reset: { title: "Sign in to reset your code", body: "Resetting keeps a checkpoint of your current code first, which needs an account." },
  compare: { title: "Sign in to compare versions", body: "Replay comparisons run two versions of your code; that needs a free account." },
  progress: { title: "Sign in to keep your progress", body: "Your chapters, drills and history are saved to your account and sync across devices." },
  coach: { title: "Sign in to use the coach", body: "The AI coach reads your code and your latest run; it is part of Premium and needs an account." },
  solution: { title: "Sign in to view the solution", body: "Opening a solution is recorded on your account, so the points rule is the same on every device." },
  open: { title: "Sign in to open this problem", body: "Every problem is listed for everyone. Opening one, running your code and keeping your progress need a free account." },
  lesson: { title: "Sign in to read the full lesson", body: "Previews are open to everyone. Full lessons, code examples and playground templates need a free account." },
  expired: { title: "Your session has ended", body: "Sign in again to keep running scenarios and syncing. Your work is still on this device." },
};

export interface GateState {
  /** Accounts are configured for this deployment. Without them the app runs local-only and nothing is gated. */
  cloud: boolean;
  signedIn: boolean;
  expired: boolean;
}

export const needsSignIn = (s: GateState) => s.cloud && (!s.signedIn || s.expired);

const FALLBACK = "/app";
const BASE = "https://archmotive.invalid";

/**
 * Where to send someone after sign-in. Only a path inside this app is accepted, so a crafted
 * value cannot turn the callback into an open redirect.
 */
export function safeReturnPath(raw: string | null | undefined): string {
  if (!raw || raw.length > 512) return FALLBACK;
  // eslint-disable-next-line no-control-regex
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || /[\u0000-\u001f\u007f]/.test(raw)) return FALLBACK;
  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return FALLBACK;
  }
  if (url.origin !== BASE || url.pathname.startsWith("/auth/")) return FALLBACK;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Sign-in providers the app supports, in the order the sign-in dialog offers them. */
export const AUTH_PROVIDERS = ["google", "github"] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];
export const PROVIDER_LABEL: Record<AuthProvider, string> = { google: "Google", github: "GitHub" };
export const isAuthProvider = (v: unknown): v is AuthProvider => AUTH_PROVIDERS.includes(v as AuthProvider);

/**
 * The providers switched on in Supabase, from its public auth settings (`external`), in display
 * order. Falls back to GitHub, the original provider, when the settings are unknown.
 */
export function enabledProviders(settings: unknown): AuthProvider[] {
  const external = (settings as { external?: Record<string, unknown> } | null | undefined)?.external;
  const on = AUTH_PROVIDERS.filter((p) => external?.[p] === true);
  return on.length ? on : ["github"];
}

/** Providers named at build time (VITE_AUTH_PROVIDERS, e.g. "google,github"); null when not set. */
export function providersFromConfig(value: string | undefined): AuthProvider[] | null {
  const list = [...new Set((value ?? "").split(",").map((p) => p.trim().toLowerCase()))].filter(isAuthProvider);
  return list.length ? AUTH_PROVIDERS.filter((p) => list.includes(p)) : null;
}

/** "Google or GitHub": the enabled providers, for sentences such as "Sign in with …". */
export const providerNames = (providers: readonly AuthProvider[]) => providers.map((p) => PROVIDER_LABEL[p]).join(" or ");

export const LAST_PROVIDER_KEY = "am.lastProvider";
export const RETURN_KEY = "am.returnTo";
export const MIGRATE_KEY = "am.migrateAfterSignIn";
export const LAST_ACCOUNT_KEY = "am.lastAccount";

export const session = {
  get(key: string): string | null {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      sessionStorage.setItem(key, value);
    } catch {
      // Without session storage the user lands on the dashboard after sign-in instead.
    }
  },
  take(key: string): string | null {
    const v = session.get(key);
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Nothing to clean up.
    }
    return v;
  },
};
