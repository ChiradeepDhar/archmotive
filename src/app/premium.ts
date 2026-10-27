// Premium status and the AI coach client. Payments are not live yet: entitlements are granted by the
// owner (early access) until a payment provider writes them. The coach streams from an Edge Function.
import { useCallback, useEffect, useState } from "react";
import type { CoachRequest } from "../../supabase/functions/coach/lib";
import { supabase } from "./supabase";

export type { CoachRequest } from "../../supabase/functions/coach/lib";

export interface PremiumStatus {
  loading: boolean;
  premium: boolean;
  validUntil: string | null;
  interested: boolean;
}

/** The signed-in learner's entitlement (row-level security returns only their own). */
export function usePremium(userId: string | null | undefined): PremiumStatus & { registerInterest: () => Promise<void> } {
  const [status, setStatus] = useState<PremiumStatus>({ loading: !!userId, premium: false, validUntil: null, interested: false });
  useEffect(() => {
    const sb = supabase();
    if (!sb || !userId) return setStatus({ loading: false, premium: false, validUntil: null, interested: false });
    let live = true;
    Promise.all([sb.from("entitlements").select("valid_until").maybeSingle(), sb.from("premium_interest").select("created_at").maybeSingle()]).then(([e, i]) => {
      if (!live) return;
      const until = (e.data?.valid_until as string | null | undefined) ?? null;
      setStatus({ loading: false, premium: !!e.data && (until === null || new Date(until) > new Date()), validUntil: until, interested: !!i.data });
    });
    return () => {
      live = false;
    };
  }, [userId]);

  const registerInterest = useCallback(async () => {
    const sb = supabase();
    if (!sb || !userId) return;
    const { error } = await sb.from("premium_interest").insert({ user_id: userId });
    if (!error || error.code === "23505") setStatus((s) => ({ ...s, interested: true }));
  }, [userId]);

  return { ...status, registerInterest };
}

export type CoachProblem = "disabled" | "not_premium" | "limit" | "busy" | "auth" | "invalid" | "network" | "refused";
export class CoachError extends Error {
  constructor(
    message: string,
    readonly problem: CoachProblem,
  ) {
    super(message);
  }
}

const PROBLEM: Record<string, CoachProblem> = {
  disabled: "disabled",
  not_premium: "not_premium",
  daily_limit: "limit",
  monthly_limit: "limit",
  too_fast: "limit",
  budget: "busy",
  auth: "auth",
  invalid: "invalid",
};

async function call(req: CoachRequest, signal?: AbortSignal): Promise<Response> {
  const sb = supabase();
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  if (!sb || !url || !key) throw new CoachError("The coach needs the online version of Archmotive.", "disabled");
  const token = (await sb.auth.getSession()).data.session?.access_token;
  if (!token) throw new CoachError("Sign in to use the coach.", "auth");
  let res: Response;
  try {
    res = await fetch(`${url}/functions/v1/coach`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify(req),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new CoachError("The coach could not be reached. Check your connection.", "network");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new CoachError(body.message ?? `The coach is unavailable (${res.status}).`, PROBLEM[body.error ?? ""] ?? (res.status === 404 ? "disabled" : "network"));
  }
  return res;
}

/** Streams a coach reply. Resolves when the reply is complete; text arrives through onText. */
export async function askCoach(req: CoachRequest, onText: (chunk: string) => void, signal?: AbortSignal): Promise<void> {
  const res = await call(req, signal);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const raw = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const event = /^event: (.*)$/m.exec(raw)?.[1];
      const data = JSON.parse(/^data: (.*)$/m.exec(raw)?.[1] ?? "null") as unknown;
      if (event === "text") onText(String(data));
      else if (event === "refusal") throw new CoachError((data as { message: string }).message, "refused");
      else if (event === "error") throw new CoachError((data as { message: string }).message, "busy");
    }
  }
}

/** The known approaches for an exercise the learner has passed. No model involved. */
export async function getEditorial(req: CoachRequest): Promise<{ reference?: Record<string, string>; alternative?: Record<string, string> } | null> {
  const res = await call({ ...req, mode: "editorial" });
  return ((await res.json()) as { solutions: { reference?: Record<string, string>; alternative?: Record<string, string> } | null }).solutions;
}
