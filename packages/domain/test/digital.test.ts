import { describe, expect, it } from "vitest";
import { parseDigitalSettings, resolveDigitalTerms } from "@bs/contracts/digital";
import { checkDigitalFileType, digitalFileExtension, digitalRichToEmailHtml, digitalRichToPlain, digitalStorageKey, entitlementState, fillPlaceholders, isOwnDigitalKey, verifyDigitalMagic } from "../src/index.ts";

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
  it("allows PDFs and basic documents and images only, and points everything else to a link", () => {
    expect(checkDigitalFileType("Book.PDF", "application/pdf").ext).toBe("pdf");
    for (const bad of ["setup.exe", "run.sh", "x.js", "page.html", "logo.svg", "noext", "a.apk", "pack.zip", "song.mp3", "film.mp4", "design.psd", "face.ttf"]) {
      expect(() => checkDigitalFileType(bad, "application/octet-stream")).toThrow(/Google Drive/);
    }
    for (const ok of ["a.docx", "a.xlsx", "a.pptx", "a.epub", "a.png", "a.jpg", "a.txt", "a.csv"]) expect(checkDigitalFileType(ok, "application/octet-stream").ext).toBe(ok.split(".")[1]);
  });
  it("refuses a declared type from another family", () => {
    expect(() => checkDigitalFileType("book.pdf", "text/html")).toThrow(/does not match/);
  });
  it("checks the first bytes against the extension", () => {
    expect(verifyDigitalMagic("pdf", enc("%PDF-1.7"))).toBe(true);
    expect(verifyDigitalMagic("pdf", enc("<html>"))).toBe(false);
    expect(verifyDigitalMagic("docx", new Uint8Array([0x50, 0x4b, 3, 4]))).toBe(true);
    expect(verifyDigitalMagic("txt", enc("hello"))).toBe(true);
    expect(verifyDigitalMagic("txt", new Uint8Array([104, 0, 105]))).toBe(false);
    expect(digitalFileExtension("a.b.c.pdf")).toBe("pdf");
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

describe("digital rich text", () => {
  const blocks = [
    { type: "paragraph", text: "Hi {{name}}, open <b>this</b> now", marks: [{ type: "link", start: 20, end: 24, href: "https://example.com/a?x=1&y=2" }, { type: "bold", start: 0, end: 2 }] },
    { type: "list", style: "ordered", items: ["One", "Two <i>"] },
  ] as never;
  it("fills placeholders and leaves an unknown one visible", () => {
    expect(fillPlaceholders("Hello {{ name }} {{nope}}", { name: "Asha" })).toBe("Hello Asha {{nope}}");
  });
  it("escapes every piece of text in an email and writes links safely", () => {
    const html = digitalRichToEmailHtml(blocks, { name: "A<b>" });
    expect(html).not.toContain("<b>");
    expect(html).toContain("A&lt;b&gt;");
    expect(html).toContain('href="https://example.com/a?x=1&amp;y=2"');
    expect(html).toContain("<ol");
    expect(html).toContain("Two &lt;i&gt;");
  });
  it("never writes a link that is not https or http", () => {
    const bad = [{ type: "paragraph", text: "click", marks: [{ type: "link", start: 0, end: 5, href: "javascript:alert(1)" }] }] as never;
    expect(digitalRichToEmailHtml(bad)).not.toContain("href");
  });
  it("writes a plain text version with the address after the link text", () => {
    expect(digitalRichToPlain(blocks, { name: "Asha" })).toContain("(https://example.com/a?x=1&y=2)");
    expect(digitalRichToPlain(blocks)).toContain("1. One");
  });
});
