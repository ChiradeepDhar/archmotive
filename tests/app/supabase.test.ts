import { describe, expect, it } from "vitest";
import { keyProblem, urlProblem } from "@/app/supabase";

const jwt = (payload: object) => `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify(payload)).replace(/=+$/, "")}.sig`;

describe("browser key guard", () => {
  it("accepts the public anon and publishable keys", () => {
    expect(keyProblem(jwt({ role: "anon", iss: "supabase" }))).toBeNull();
    expect(keyProblem("sb_publishable_abc123")).toBeNull();
  });

  it("refuses keys that bypass row-level security", () => {
    expect(keyProblem(jwt({ role: "service_role", iss: "supabase" }))).toMatch(/service_role/);
    expect(keyProblem("sb_secret_abc123")).toMatch(/secret/);
  });

  it("only accepts a Supabase project URL over HTTPS", () => {
    expect(urlProblem("https://abcdefghijklmnop.supabase.co")).toBeNull();
    expect(urlProblem("http://abcdefghijklmnop.supabase.co")).not.toBeNull();
    expect(urlProblem("https://evil.example.com")).not.toBeNull();
  });
});
