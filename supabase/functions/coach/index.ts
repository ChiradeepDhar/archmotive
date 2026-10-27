// AfterMerge AI coach (premium), a Supabase Edge Function.
//
// 1. Accepts only allowed browser origins and a signed-in learner's token.
// 2. Loads the exercise (and, for reviews and editorials, the answer keys) from the database with the
//    service role. The browser never supplies exercise content and never receives answer keys,
//    except in an editorial after the learner reports a pass.
// 3. Reserves the worst-case cost in Postgres (per-user and global caps), streams Claude's reply as
//    server-sent events, then settles the real cost. Only counts are stored, never code or prompts.
//
// Off, and free, until both secrets are set: ANTHROPIC_API_KEY and AI_ENABLED=true.
// Optional secrets: COACH_DAILY_REQUESTS, COACH_MONTHLY_REQUESTS, COACH_DAILY_BUDGET_USD, COACH_ALLOWED_ORIGINS.
import Anthropic from "npm:@anthropic-ai/sdk@0.133.0";
import { createClient } from "npm:@supabase/supabase-js@2.117.3";
import {
  LIMITS,
  MAX_TOKENS,
  MODEL,
  POLICY,
  REFUSAL_COPY,
  REFUSED,
  corsHeaders,
  costMicroUsd,
  exerciseContext,
  learnerMessage,
  parseRequest,
  reserveMicroUsd,
} from "./lib.ts";

const env = (name: string) => Deno.env.get(name) ?? "";
const num = (name: string, fallback: number) => (Number.isFinite(Number(env(name))) && env(name) ? Number(env(name)) : fallback);

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get("origin"), env("COACH_ALLOWED_ORIGINS"));
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...(cors ?? {}), "Content-Type": "application/json" } });
  if (!cors) return json(403, { error: "origin", message: "This origin may not call the coach." });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });

  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const { data: auth } = await admin.auth.getUser(token);
  const user = auth?.user;
  if (!user) return json(401, { error: "auth", message: "Sign in to use the coach." });

  const parsed = parseRequest(await req.json().catch(() => null));
  if (!parsed.ok) return json(400, { error: "invalid", message: parsed.error });
  const r = parsed.value;

  // ai_reserve checks the entitlement again inside the database; this early check keeps editorials honest too.
  const { data: ent } = await admin.from("entitlements").select("valid_until").eq("user_id", user.id).maybeSingle();
  const premium = !!ent && (ent.valid_until === null || new Date(ent.valid_until as string).getTime() > Date.now());
  if (!premium) return json(403, { error: "not_premium", message: REFUSAL_COPY.not_premium.message });

  const { data: version } = await admin.from("exercise_versions").select("body").eq("exercise_id", r.exerciseId).eq("revision", r.revision).maybeSingle();
  if (!version) return json(404, { error: "missing", message: "That exercise version does not exist." });

  const needsAnswers = r.mode === "review" || r.mode === "editorial";
  const solutions = needsAnswers
    ? ((await admin.from("exercise_solutions").select("files").eq("exercise_id", r.exerciseId).eq("revision", r.revision).maybeSingle()).data?.files ?? null)
    : null;

  // Editorials need no model: the known approaches, after a pass. Free to run.
  if (r.mode === "editorial") return json(200, { solutions });

  if (env("AI_ENABLED") !== "true" || !env("ANTHROPIC_API_KEY")) return json(503, { error: "disabled", message: "The AI coach is not switched on yet." });

  const system = [
    { type: "text" as const, text: POLICY, cache_control: { type: "ephemeral" as const, ttl: "1h" as const } },
    { type: "text" as const, text: exerciseContext(version.body as Record<string, unknown>, solutions), cache_control: { type: "ephemeral" as const, ttl: "1h" as const } },
  ];
  const message = learnerMessage(r);
  const mode = r.mode as keyof typeof MAX_TOKENS;
  const reserved = reserveMicroUsd(mode, POLICY.length + system[1].text.length + message.length);
  const { data: verdict, error: reserveError } = await admin.rpc("ai_reserve", {
    p_user: user.id,
    p_reserve_microusd: reserved,
    p_daily_requests: num("COACH_DAILY_REQUESTS", LIMITS.dailyRequests),
    p_monthly_requests: num("COACH_MONTHLY_REQUESTS", LIMITS.monthlyRequests),
    p_daily_budget_microusd: Math.round(num("COACH_DAILY_BUDGET_USD", LIMITS.dailyBudgetUsd) * 1_000_000),
    p_min_interval_ms: LIMITS.minIntervalMs,
  });
  if (reserveError) return json(500, { error: "limits", message: "The coach could not check your limits." });
  if (verdict !== "ok") {
    const copy = REFUSAL_COPY[verdict as string] ?? { status: 429, message: "The coach is unavailable right now." };
    return json(copy.status, { error: verdict, message: copy.message });
  }

  const settle = (inputTokens: number, outputTokens: number, cost: number) =>
    admin.rpc("ai_settle", { p_user: user.id, p_reserved_microusd: reserved, p_input_tokens: inputTokens, p_output_tokens: outputTokens, p_cost_microusd: cost });

  const client = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      try {
        const stream = client.beta.messages.stream({
          model: MODEL,
          max_tokens: MAX_TOKENS[mode],
          betas: ["server-side-fallback-2026-07-01"],
          // Re-runs a request the model declines on Anthropic's recommended fallback, server-side.
          fallbacks: "default",
          thinking: { type: "adaptive" },
          output_config: { effort: "medium" },
          system,
          messages: [{ role: "user", content: message }],
        } as unknown as Anthropic.Beta.Messages.MessageStreamParams);
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") send("text", event.delta.text);
        }
        const final = await stream.finalMessage();
        const usage = final.usage;
        await settle(usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0), usage.output_tokens, costMicroUsd(final.model, usage));
        if (final.stop_reason === "refusal") send("refusal", REFUSED);
        send("done", { stop: final.stop_reason });
      } catch (err) {
        await settle(0, 0, 0);
        const status = err instanceof Anthropic.APIError ? err.status : undefined;
        console.error(`coach failed${status ? ` (${status})` : ""}: ${err instanceof Error ? err.message : String(err)}`);
        send("error", { message: status === 429 || status === 529 ? "The coach is busy. Please try again in a minute." : "The coach could not answer just now." });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, { headers: { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
});
