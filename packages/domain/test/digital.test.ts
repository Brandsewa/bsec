import { describe, expect, it } from "vitest";
import { parseDigitalSettings, resolveDigitalTerms } from "@bs/contracts/digital";
import { checkDigitalFileType, digitalFileExtension, digitalStorageKey, entitlementState, isOwnDigitalKey, verifyDigitalMagic } from "../src/index.ts";

const enc = (s: string) => new TextEncoder().encode(s);

describe("digital terms", () => {
  const store = parseDigitalSettings({});
  it("defaults to 5 downloads and no expiry", () => {
    expect(store.defaultDownloadLimit).toBe(5);
    expect(store.defaultAccessDays).toBeNull();
    expect(store.requireConsent).toBe(true);
  });
  it("lets the product override the store, including unlimited and lifetime", () => {
    expect(resolveDigitalTerms(store, {})).toEqual({ downloadLimit: 5, accessDays: null });
    expect(resolveDigitalTerms(store, { downloadLimit: 2, accessDays: 30 })).toEqual({ downloadLimit: 2, accessDays: 30 });
    expect(resolveDigitalTerms({ ...store, defaultAccessDays: 90 }, { unlimitedDownloads: true, lifetimeAccess: true })).toEqual({ downloadLimit: null, accessDays: null });
  });
  it("falls back to defaults when the stored value is unreadable", () => {
    expect(parseDigitalSettings({ defaultDownloadLimit: "lots" }).defaultDownloadLimit).toBe(5);
  });
});

describe("digital files", () => {
  it("allows documents, media and archives but never programs or scripts", () => {
    expect(checkDigitalFileType("Book.PDF", "application/pdf").ext).toBe("pdf");
    for (const bad of ["setup.exe", "run.sh", "x.js", "page.html", "logo.svg", "noext", "a.apk"]) {
      expect(() => checkDigitalFileType(bad, "application/octet-stream")).toThrow(/cannot be sold/);
    }
  });
  it("refuses a declared type from another family", () => {
    expect(() => checkDigitalFileType("song.mp3", "text/html")).toThrow(/does not match/);
  });
  it("checks the first bytes against the extension", () => {
    expect(verifyDigitalMagic("pdf", enc("%PDF-1.7"))).toBe(true);
    expect(verifyDigitalMagic("pdf", enc("<html>"))).toBe(false);
    expect(verifyDigitalMagic("zip", new Uint8Array([0x50, 0x4b, 3, 4]))).toBe(true);
    expect(verifyDigitalMagic("txt", enc("hello"))).toBe(true);
    expect(verifyDigitalMagic("txt", new Uint8Array([104, 0, 105]))).toBe(false);
    expect(digitalFileExtension("a.b.c.zip")).toBe("zip");
  });
  it("keeps every key inside the store's own folder", () => {
    const key = digitalStorageKey("t1", "p1", "a1", "pdf");
    expect(key).toBe("digital/t1/p1/a1.pdf");
    expect(isOwnDigitalKey(key, "t1")).toBe(true);
    expect(isOwnDigitalKey(key, "t2")).toBe(false);
    expect(isOwnDigitalKey(key, "t1", "p2")).toBe(false);
    expect(isOwnDigitalKey("digital/t1/../t2/x.pdf", "t2")).toBe(false);
  });
});

describe("entitlement state", () => {
  const now = new Date("2026-12-06T00:00:00Z");
  it("is revoked before expired before active", () => {
    expect(entitlementState({ revokedAt: now, expiresAt: null }, now)).toBe("revoked");
    expect(entitlementState({ revokedAt: null, expiresAt: new Date("2026-12-05T00:00:00Z") }, now)).toBe("expired");
    expect(entitlementState({ revokedAt: null, expiresAt: new Date("2026-12-07T00:00:00Z") }, now)).toBe("active");
    expect(entitlementState({ revokedAt: null, expiresAt: null }, now)).toBe("active");
  });
});
