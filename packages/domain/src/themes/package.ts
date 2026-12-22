import { z } from "zod";
import { resolveDefaultPages, validateBlockDocument, type BlockInstance } from "@bs/blocks";

/**
 * A theme as one file (`themes/*.json`), so it can be built and checked on a developer's machine and then imported in
 * Super Admin. It holds only what the theme editor holds: tokens and block documents, never code (ADR-010).
 */
export const THEME_PACKAGE_FORMAT = "bs-theme@1";

export const ThemePackageSchema = z.strictObject({
  format: z.literal(THEME_PACKAGE_FORMAT),
  code: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/, "Use lowercase letters, numbers and dashes"),
  name: z.string().min(1).max(120),
  industry: z.string().max(60).default("general"),
  description: z.string().max(500).optional(),
  features: z.array(z.string().max(80)).max(10).default([]),
  tokens: z.record(z.string(), z.unknown()),
  pages: z.record(z.string().regex(/^[a-z0-9-]{1,40}$/), z.array(z.unknown())),
});
export type ThemePackage = z.infer<typeof ThemePackageSchema>;

/** Everything wrong with a theme file, in words; an empty list means it can be imported. */
export function checkThemePackage(input: unknown): { problems: string[]; theme: (ThemePackage & { pages: Record<string, BlockInstance[]> }) | null } {
  const parsed = ThemePackageSchema.safeParse(input);
  if (!parsed.success) return { problems: parsed.error.issues.map((i) => `${i.path.join(".") || "file"}: ${i.message}`), theme: null };
  const theme = parsed.data;
  const problems: string[] = [];
  const pages: Record<string, BlockInstance[]> = {};
  if (!theme.pages["home"]) problems.push('pages: a theme must have a "home" page');
  for (const [key, blocks] of Object.entries(theme.pages)) {
    const result = validateBlockDocument({ version: 1, blocks });
    if (!result.success) {
      problems.push(...result.errors.map((e) => `pages.${key}.${e.path}: ${e.message}`));
      continue;
    }
    pages[key] = result.data.blocks;
    // Validation drops what it does not know, so a misspelt setting or a removed block would vanish without a word.
    problems.push(...dropped(blocks, result.data.blocks, `pages.${key}`));
  }
  if (theme.tokens["defaultPages"] !== undefined) {
    try {
      resolveDefaultPages(theme.tokens["defaultPages"]);
    } catch (e) {
      problems.push(`tokens.defaultPages: ${e instanceof Error ? e.message : "invalid"}`);
    }
  }
  return { problems, theme: problems.length === 0 ? { ...theme, pages } : null };
}

function dropped(given: unknown, kept: unknown, at: string): string[] {
  if (Array.isArray(given)) {
    if (!Array.isArray(kept) || kept.length !== given.length) return [`${at}: an entry is not recognised and would be dropped`];
    return given.flatMap((v, i) => dropped(v, kept[i], `${at}.${i}`));
  }
  if (!given || typeof given !== "object") return [];
  const other = (kept ?? {}) as Record<string, unknown>;
  return Object.entries(given).flatMap(([k, v]) => (k in other ? dropped(v, other[k], `${at}.${k}`) : [`${at}.${k}: not a setting of this block`]));
}
