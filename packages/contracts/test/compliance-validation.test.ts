import { describe, expect, it } from "vitest";
import { validateFssai } from "../src/compliance.ts";
import { validateGstin } from "../src/gst-validation.ts";

describe("shared GSTIN and FSSAI validation (8-F1)", () => {
  it("validates GSTIN format, checksum, and state match", () => {
    expect(validateGstin("27AAPFU0939F1ZV", "Maharashtra").valid).toBe(true);
    expect(validateGstin("27AAPFU0939F1Z", "Maharashtra").valid).toBe(false);
    expect(validateGstin("27AAPFU0939F1ZA", "Maharashtra").valid).toBe(false);
    expect(validateGstin("27AAPFU0939F1ZV", "Karnataka").valid).toBe(false);
  });

  it("validates FSSAI 14 digits, type, and non-past expiry in India time", () => {
    const now = new Date("2026-12-25T10:00:00Z");
    expect(validateFssai("12345678901234", "licence", "2026-12-25", now).valid).toBe(true);
    expect(validateFssai("1234567890123", "licence", "2027-01-01", now)).toMatchObject({ valid: false, field: "number" });
    expect(validateFssai("1234567890abcd", "licence", "2027-01-01", now)).toMatchObject({ valid: false, field: "number" });
    expect(validateFssai("12345678901234", "", "2027-01-01", now)).toMatchObject({ valid: false, field: "type" });
    expect(validateFssai("12345678901234", "licence", "2025-01-01", now)).toMatchObject({ valid: false, field: "expiry" });
  });
});
