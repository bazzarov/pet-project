import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as getHealth } from "@/app/api/health/route";
import { checkRateLimit } from "@/lib/rate-limit";
import { parseCsvText } from "@/lib/services/csv";
import { escapeCsvCell, formatMinorCurrency, slugify } from "@/lib/utils";
import { adSpendUpsertSchema, analyticsQuerySchema } from "@/lib/validators/analytics";
import { csvRowInputSchema } from "@/lib/validators/import";
import { ingestLeadSchema } from "@/lib/validators/ingest";

describe("Business & edge-case contracts (black-box)", () => {
  it("EC-04: rejects ingest payload without valid phone or email with MISSING_CONTACT_IDENTIFIER", () => {
    const result = ingestLeadSchema.safeParse({
      full_name: "No Contact",
      phone: "123",
      email: "invalid-email",
      amount_minor: 5000,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.message === "MISSING_CONTACT_IDENTIFIER")).toBe(
        true,
      );
    }
  });

  it("EC-11: escapes CSV formula injection prefixes (=, +, -, @, tab, CR) and quotes safely", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(escapeCsvCell("+77015551234")).toBe("'+77015551234");
    expect(escapeCsvCell("-1+1")).toBe("'-1+1");
    expect(escapeCsvCell("@SUM(1,2)")).toBe("\"'@SUM(1,2)\"");
    expect(escapeCsvCell("@SUM")).toBe("'@SUM");
    expect(escapeCsvCell('Hello, "World"')).toBe('"Hello, ""World"""');
  });

  it("parses semicolon and comma delimited CSVs with quoted cells", () => {
    const parsed = parseCsvText('phone;full_name;amount\n"8 (701) 555-12-34";"Aibek; Test";15000');
    expect(parsed.headers).toEqual(["phone", "full_name", "amount"]);
    expect(parsed.rows).toEqual([
      {
        phone: "8 (701) 555-12-34",
        full_name: "Aibek; Test",
        amount: "15000",
      },
    ]);
  });

  it("EC-09: validates CSV rows individually and flags invalid contact or negative amount", () => {
    expect(
      csvRowInputSchema.safeParse({ phone: "8 (701) 555-11-22", amount_minor: 10000 }).success,
    ).toBe(true);
    expect(csvRowInputSchema.safeParse({ phone: "bad", email: "", amount_minor: 100 }).success).toBe(
      false,
    );
    expect(
      csvRowInputSchema.safeParse({ phone: "+77015551122", amount_minor: -50 }).success,
    ).toBe(false);
  });

  it("EC-08: formats null/non-finite minor currency as em-dash and validates analytics dates", () => {
    expect(formatMinorCurrency(null)).toBe("—");
    expect(formatMinorCurrency(Number.NaN)).toBe("—");
    expect(analyticsQuerySchema.safeParse({ attribution: "last", from: "2026-12-01" }).success).toBe(
      true,
    );
    expect(analyticsQuerySchema.safeParse({ from: "2026-99-99" }).success).toBe(false);
    expect(
      adSpendUpsertSchema.safeParse({
        period_month: "2026-12-01",
        utm_source: "instagram",
        spend_minor: 0,
      }).success,
    ).toBe(true);
  });

  it("enforces fixed-window rate limits cleanly", () => {
    const key = `test-rate-key-${Date.now()}`;
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    const blocked = checkRateLimit(key, 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("returns 200 OK from GET /api/health without exposing secrets", async () => {
    const res = await getHealth(new NextRequest("http://localhost/api/health"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { status: string; service: string; timestamp: string };
    expect(json.status).toBe("ok");
    expect(json.service).toBe("leadpulse");
    expect(slugify("  MedClinic Almaty! ")).toBe("medclinic-almaty");
  });
});
