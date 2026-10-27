// The browser's Supabase client. Only the public (anon or publishable) key may ship to browsers;
// row-level security is what protects data. A server-side key here would bypass RLS for everyone,
// so the client refuses to start rather than risk it.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function keyProblem(key: string): string | null {
  if (key.startsWith("sb_secret_")) return "a secret key";
  const parts = key.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))) as { role?: string };
      if (payload.role === "service_role") return "the service_role key";
    } catch {
      return "not a valid key";
    }
  }
  return null;
}

export function urlProblem(url: string): string | null {
  return /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) ? null : "VITE_SUPABASE_URL must look like https://<project-ref>.supabase.co";
}

let client: SupabaseClient | null | undefined;

/** Null when cloud sync is not configured for this build; the app then stays local-only. */
export function supabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  if (!url || !key) return (client = null);
  const problem = urlProblem(url) ?? keyProblem(key);
  if (problem) {
    console.error(`Cloud sync disabled: ${problem.startsWith("VITE_") ? problem : `VITE_SUPABASE_ANON_KEY is ${problem}, which must never ship to browsers.`}`);
    return (client = null);
  }
  client = createClient(url, key, {
    auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return client;
}

export const AUTH_CALLBACK_PATH = "/auth/callback";

/** Supabase's public auth settings (which sign-in providers are on). Null when unknown. */
export async function fetchAuthSettings(timeoutMs = 6000): Promise<unknown> {
  if (!supabase()) return null;
  const url = (import.meta.env.VITE_SUPABASE_URL as string).trim();
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string).trim();
  try {
    const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, credentials: "omit", signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
