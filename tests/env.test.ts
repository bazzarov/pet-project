import { describe, expect, it } from "vitest";
import { getOptionalPostHogConfig, parsePublicEnv, parseServerEnv } from "@/lib/env";

describe("env validation", () => {
  it("parses valid public env vars", () => {
    const parsed = parsePublicEnv({
      NEXT_PUBLIC_APP_URL: "https://leadpulse.example.com",
      NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    });

    expect(parsed.NEXT_PUBLIC_SUPABASE_URL).toBe("https://abc.supabase.co");
    expect(parsed.NEXT_PUBLIC_POSTHOG_HOST).toBe("https://us.i.posthog.com");
  });

  it("throws on missing required server env vars", () => {
    expect(() =>
      parseServerEnv({
        NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
      }),
    ).toThrow();
  });

  it("parses valid server env vars", () => {
    const parsed = parseServerEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-secret",
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/postgres",
    });

    expect(parsed.SUPABASE_SERVICE_ROLE_KEY).toBe("service-role-secret");
  });

  it("returns null for PostHog when key is omitted", () => {
    expect(getOptionalPostHogConfig({})).toBeNull();
  });
});
