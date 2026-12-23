import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import {
  PRODUCT_EVENTS,
  sanitizeEventProperties,
} from "@/lib/analytics/events";
import { parseServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      results.push(full);
    }
  }
  return results;
}

describe("Secret leak & PII telemetry guards", () => {
  it("never imports server-only secrets or admin/db clients in any 'use client' component", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const files = collectSourceFiles(srcDir);
    const clientFiles = files.filter((file) => {
      const content = fs.readFileSync(file, "utf8");
      return content.startsWith('"use client"') || content.startsWith("'use client'");
    });

    expect(clientFiles.length).toBeGreaterThan(0);

    const forbiddenPatterns = [
      "SUPABASE_SERVICE_ROLE_KEY",
      "DATABASE_URL",
      "DIRECT_URL",
      "SENTRY_AUTH_TOKEN",
      "FOUNDER_USER_IDS",
      "@/lib/supabase/admin",
      "parseServerEnv",
      "getDb",
    ];

    for (const file of clientFiles) {
      const content = fs.readFileSync(file, "utf8");
      for (const pattern of forbiddenPatterns) {
        expect(content, `${path.relative(srcDir, file)} must not reference ${pattern}`).not.toContain(
          pattern,
        );
      }
    }
  });

  it("never hardcodes real secret tokens or service keys in src/", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const files = collectSourceFiles(srcDir);

    const secretRegexes = [
      /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, // JWT
      /sbp_[a-f0-9]{20,}/i, // Supabase personal token
      /sk_live_[A-Za-z0-9]{16,}/, // Stripe-like secret
      /postgres(?:ql)?:\/\/[^/\s]+:[^@\s]+@[^/\s]+/i, // DB URL with credentials
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      for (const regex of secretRegexes) {
        expect(content, `Potential hardcoded secret in ${file}`).not.toMatch(regex);
      }
    }
  });

  it("blocks parseServerEnv and createSupabaseAdminClient when window is defined (client guard)", () => {
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      value: {},
      configurable: true,
    });

    try {
      expect(() =>
        parseServerEnv({
          NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
          NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
          SUPABASE_SERVICE_ROLE_KEY: "secret",
          DATABASE_URL: "postgresql://localhost/db",
        }),
      ).toThrow();
      expect(() => createSupabaseAdminClient()).toThrow();
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, "window", {
          value: originalWindow,
          configurable: true,
        });
      }
    }
  });

  it("strips all PII and secret fields from every PostHog product event", () => {
    const dirtyProps = {
      workspace_id: "ws-1",
      plan: "free",
      key_prefix: "lp_live_abcd",
      source_type: "webhook",
      is_new_contact: true,
      has_utm: true,
      utm_source: "instagram",
      lead_id: "lead-1",
      from_stage_type: "open",
      to_stage_type: "won",
      has_amount: true,
      total_rows: 10,
      matched_rows: 8,
      created_leads: 2,
      error_count: 0,
      period_month: "2026-12-01",
      currency: "KZT",
      // Forbidden PII & secrets:
      phone: "+77015551234",
      email: "user@example.kz",
      full_name: "Aibek Nurpeisov",
      raw_payload: "secret-payload",
      plaintext_key: "lp_live_secret_123456",
      key_hash: "deadbeef",
      filename: "clients_alina.csv",
      ip: "192.168.1.1",
    };

    for (const eventName of Object.values(PRODUCT_EVENTS)) {
      const sanitized = sanitizeEventProperties(eventName, dirtyProps);
      expect(sanitized).not.toHaveProperty("phone");
      expect(sanitized).not.toHaveProperty("email");
      expect(sanitized).not.toHaveProperty("full_name");
      expect(sanitized).not.toHaveProperty("raw_payload");
      expect(sanitized).not.toHaveProperty("plaintext_key");
      expect(sanitized).not.toHaveProperty("key_hash");
      expect(sanitized).not.toHaveProperty("filename");
      expect(sanitized).not.toHaveProperty("ip");
    }
  });

  it("rejects missing or non-lp_live_ API keys on POST /api/v1/ingest with unified 401", async () => {
    vi.doMock("@/db", () => ({
      apiKeys: {},
      getDb: vi.fn(() => {
        throw new Error("DB must not be called for malformed key");
      }),
    }));

    const { POST } = await import("@/app/api/v1/ingest/route");

    const noKeyRes = await POST(
      new NextRequest("http://localhost/api/v1/ingest", {
        method: "POST",
        body: JSON.stringify({ phone: "+77015551234" }),
      }),
    );
    expect(noKeyRes.status).toBe(401);
    const noKeyBody = (await noKeyRes.json()) as { error: { code: string } };
    expect(noKeyBody.error.code).toBe("INVALID_API_KEY");

    const badPrefixRes = await POST(
      new NextRequest("http://localhost/api/v1/ingest", {
        method: "POST",
        headers: { authorization: "Bearer wrong_prefix_123" },
        body: JSON.stringify({ phone: "+77015551234" }),
      }),
    );
    expect(badPrefixRes.status).toBe(401);
    const badPrefixBody = (await badPrefixRes.json()) as { error: { code: string } };
    expect(badPrefixBody.error.code).toBe("INVALID_API_KEY");
  });
});
