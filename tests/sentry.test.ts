import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { scrubSentryEvent } from "@/lib/sentry";

describe("scrubSentryEvent", () => {
  it("removes cookies, request body, PII user fields, and sensitive headers", () => {
    const input = {
      request: {
        headers: {
          Authorization: "Bearer super-secret",
          "x-api-key": "lp_live_123",
          "content-type": "application/json",
        },
        cookies: { sb_token: "secret-cookie" },
        data: { phone: "+77011234567", email: "lead@example.com" },
      },
      user: {
        id: "user-1",
        email: "owner@example.com",
        ip_address: "127.0.0.1",
        username: "owner",
      },
    } as unknown as ErrorEvent;

    const scrubbed = scrubSentryEvent(input);

    expect(scrubbed.request?.headers?.Authorization).toBe("[Filtered]");
    expect(scrubbed.request?.headers?.["x-api-key"]).toBe("[Filtered]");
    expect(scrubbed.request?.headers?.["content-type"]).toBe("application/json");
    expect(scrubbed.request?.cookies).toBeUndefined();
    expect(scrubbed.request?.data).toBeUndefined();
    expect(scrubbed.user?.id).toBe("user-1");
    expect(scrubbed.user?.email).toBeUndefined();
    expect(scrubbed.user?.ip_address).toBeUndefined();
    expect(scrubbed.user?.username).toBeUndefined();
  });
});
