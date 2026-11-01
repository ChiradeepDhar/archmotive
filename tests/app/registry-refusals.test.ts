// How the production content source reads refusals from exercise_body and content_module
// (migration 0019): a visitor is asked to sign in, a learner without Premium sees the unlock panel,
// and a learner past the fair-use allowance is told when it resets.
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/app/supabase", () => ({ supabase: () => ({ rpc }) }));

const { supabaseContent } = await import("@/content/registry");
const reply = (status: number, code: string, message: string, hint: string | null = null) => ({ data: null, error: { code, message, hint }, status });

beforeEach(() => rpc.mockReset());

describe("refusals from the content functions", () => {
  it("asks a visitor to sign in: the API refuses before the function runs", async () => {
    rpc.mockResolvedValue(reply(401, "42501", "permission denied for function exercise_body"));
    await expect(supabaseContent()!.exercise("ch1", 1)).rejects.toMatchObject({ reason: "signin" });
    rpc.mockResolvedValue(reply(401, "42501", "permission denied for function content_module"));
    await expect(supabaseContent()!.module("a".repeat(64), "repo")).rejects.toMatchObject({ reason: "signin" });
  });

  it("treats a signed-in learner's refusal as Premium", async () => {
    rpc.mockResolvedValue(reply(403, "42501", "premium exercise"));
    await expect(supabaseContent()!.exercise("drill:vip", 1)).resolves.toBeNull();
    rpc.mockResolvedValue(reply(403, "42501", "premium content"));
    await expect(supabaseContent()!.module("a".repeat(64), "repo")).rejects.toMatchObject({ reason: "locked" });
  });

  it("explains the fair-use allowance and unknown problems", async () => {
    rpc.mockResolvedValue(reply(400, "54000", "daily allowance reached", "retry_after=3600"));
    await expect(supabaseContent()!.exercise("ch1", 1)).rejects.toMatchObject({ reason: "limit" });
    rpc.mockResolvedValue(reply(400, "P0002", "unknown exercise"));
    await expect(supabaseContent()!.exercise("ch9", 1)).rejects.toMatchObject({ reason: "missing" });
  });
});
