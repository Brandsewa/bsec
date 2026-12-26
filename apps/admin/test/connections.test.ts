import { describe, expect, it } from "vitest";
import { DEFAULT_CONSENT_SETTINGS, type ConsentSettings } from "@bs/contracts";
import { consentWith, fieldError, PROVIDERS, valuesOf } from "../src/components/connections/providers.ts";

const field = (key: string) => PROVIDERS.flatMap((p) => p.fields).find((f) => f.key === key)!;

describe("connections", () => {
  const saved: ConsentSettings = {
    ...DEFAULT_CONSENT_SETTINGS,
    title: "Our cookies",
    integrations: { ga4MeasurementId: "G-ABC123XYZ", metaPixelId: "1234567890123456", metaTestEventCode: "TEST123" },
  };

  it("saves what was loaded unchanged, keeping the banner wording", () => {
    const next = consentWith(saved, valuesOf(saved));
    expect(next.title).toBe("Our cookies");
    expect(next.integrations).toEqual({ ...saved.integrations, googleSiteVerification: null });
    expect(next.enabled).toBe(true);
  });

  it("tidies values, clears empty ones and leaves the banner alone for a code that sets no cookie", () => {
    const next = consentWith(DEFAULT_CONSENT_SETTINGS, { ga4MeasurementId: "", metaPixelId: " ", metaTestEventCode: "", googleSiteVerification: " abcdefghij0123456789_- " });
    expect(next.enabled).toBe(false);
    expect(next.integrations).toEqual({ ga4MeasurementId: null, metaPixelId: null, metaTestEventCode: null, googleSiteVerification: "abcdefghij0123456789_-" });
  });

  it("refuses a pasted tag or a wrong ID", () => {
    expect(fieldError(field("googleSiteVerification"), '<meta name="google-site-verification" content="abc">')).toBeTruthy();
    expect(fieldError(field("ga4MeasurementId"), "UA-1-1")).toBeTruthy();
    expect(fieldError(field("ga4MeasurementId"), " g-abc123xyz ")).toBeUndefined();
    expect(fieldError(field("metaPixelId"), "")).toBeUndefined();
  });
});
