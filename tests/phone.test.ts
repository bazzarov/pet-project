import { describe, expect, it } from "vitest";
import { normalizeEmail, normalizePhone } from "@/lib/phone";

describe("normalizePhone", () => {
  it("normalizes Kazakhstan local 8-prefix numbers to +7 E.164", () => {
    expect(normalizePhone("8 (701) 123-45-67")).toBe("+77011234567");
  });

  it("normalizes 10-digit 7xx numbers to +7 E.164", () => {
    expect(normalizePhone("7771234567")).toBe("+77771234567");
  });

  it("preserves valid international numbers with leading plus", () => {
    expect(normalizePhone("+1 (415) 555-2671")).toBe("+14155552671");
  });

  it("returns null for empty or too-short numbers", () => {
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("12345")).toBeNull();
  });
});

describe("normalizeEmail", () => {
  it("trims whitespace and lowercases email addresses", () => {
    expect(normalizeEmail("  User.Name@Example.KZ  ")).toBe("user.name@example.kz");
  });

  it("returns null for invalid empty strings", () => {
    expect(normalizeEmail("   ")).toBeNull();
    expect(normalizeEmail("not-an-email")).toBeNull();
  });
});
