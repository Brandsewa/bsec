/**
 * Pure rules for the SEO health checks added in docs/SEO-PLATFORM-GAPS-PLAN.md slice 3 (G3, G4): title and description length,
 * duplicate descriptions, pages whose only H1 is hidden, and more than one email address across a store's pages. Only what the
 * merchant typed is judged (the SEO title and description fields); the storefront's generated fallbacks are not the merchant's to fix.
 * No database here, so every rule is unit-tested.
 */

export interface MetaItem {
  path: string;
  title?: string | null | undefined;
  description?: string | null | undefined;
}

export interface MetaProblems {
  titlesTooLong: number;
  titlesTooShort: number;
  descriptionsTooShort: number;
  descriptionsTooLong: number;
  /** Pages that share a description with at least one other page (each page counted once). */
  duplicateDescriptions: number;
}

/** Search results cut a title at about 60 characters and a description at about 160. */
export const TITLE_MAX = 60;
export const TITLE_MIN = 30;
export const DESCRIPTION_MIN = 70;
export const DESCRIPTION_MAX = 160;

const clean = (s: string | null | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();

export function metaProblems(items: readonly MetaItem[]): MetaProblems {
  const out: MetaProblems = { titlesTooLong: 0, titlesTooShort: 0, descriptionsTooShort: 0, descriptionsTooLong: 0, duplicateDescriptions: 0 };
  const byDescription = new Map<string, number>();
  for (const it of items) {
    const title = clean(it.title);
    const description = clean(it.description);
    if (title) {
      if (title.length > TITLE_MAX) out.titlesTooLong += 1;
      else if (title.length < TITLE_MIN) out.titlesTooShort += 1;
    }
    if (description) {
      if (description.length < DESCRIPTION_MIN) out.descriptionsTooShort += 1;
      else if (description.length > DESCRIPTION_MAX) out.descriptionsTooLong += 1;
      const key = description.toLowerCase();
      byDescription.set(key, (byDescription.get(key) ?? 0) + 1);
    }
  }
  for (const n of byDescription.values()) if (n > 1) out.duplicateDescriptions += n;
  return out;
}

/** Whether a page document produces a heading of level 1 (a Heading block set to h1, or a slider whose first slide uses h1). */
export function documentHasH1(document: unknown): boolean {
  try {
    const json = JSON.stringify(document) ?? "";
    return /"level":"h1"/.test(json) || /"titleTag":"h1"/.test(json);
  } catch {
    return false;
  }
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;

/** Distinct lower-case email addresses in some text (file-name look-alikes such as `logo@2x.png` are skipped). */
export function emailsIn(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.match(EMAIL) ?? []) {
    const e = m.toLowerCase().replace(/[.,;:]+$/, "");
    if (/\.(png|jpe?g|webp|gif|svg|avif)$/.test(e)) continue;
    found.add(e);
  }
  return [...found];
}
