import { cleanRichDescription } from "../rich-description.ts";
import type { PolicyBlock } from "../policies/validator.ts";

/**
 * Formatted text for digital deliveries (ADR-060): messages shown after payment and the merchant's delivery email wording.
 * Stored as the same validated blocks as policies (headings, paragraphs with bold, italic and https links, lists, dividers),
 * so no merchant HTML ever reaches a page or an email (ADR-010).
 */
export interface DigitalRichValue {
  v: 1;
  blocks: PolicyBlock[];
}

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c] ?? c);
const SAFE_HREF = /^https?:\/\/[^\s"'<>]+$/i;

/** Validates and normalises what the editor sent; empty content is null. Throws a Bad Request on invalid blocks or unsafe links. */
export function cleanDigitalRich(input: unknown): DigitalRichValue | null {
  return cleanRichDescription(input) as DigitalRichValue | null;
}

export type RichVars = Record<string, string>;

/** `{{name}}` style placeholders; an unknown one is left as typed so the merchant sees the typo. */
export function fillPlaceholders(text: string, vars: RichVars): string {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k: string) => vars[k.toLowerCase()] ?? m);
}

type Mark = { type: "bold" | "italic" | "link"; start: number; end: number; href?: string | undefined };
type Segment = { text: string; bold: boolean; italic: boolean; href: string | null };

function segments(text: string, marks: readonly Mark[] | undefined): Segment[] {
  const ms = marks ?? [];
  const cuts = [...new Set([0, text.length, ...ms.flatMap((m) => [m.start, m.end])])].filter((n) => n >= 0 && n <= text.length).sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const from = cuts[i] as number;
    const to = cuts[i + 1] as number;
    if (to <= from) continue;
    const covering = ms.filter((m) => m.start <= from && m.end >= to);
    const link = covering.find((m) => m.type === "link" && m.href && SAFE_HREF.test(m.href));
    out.push({ text: text.slice(from, to), bold: covering.some((m) => m.type === "bold"), italic: covering.some((m) => m.type === "italic"), href: link?.href ?? null });
  }
  return out;
}

/** Plain text version: links are written as "text (address)". Used for the text part of an email and for search. */
export function digitalRichToPlain(blocks: readonly PolicyBlock[], vars: RichVars = {}): string {
  const lines: string[] = [];
  for (const b of blocks) {
    if (b.type === "heading") lines.push(fillPlaceholders(b.text, vars));
    else if (b.type === "paragraph") {
      lines.push(segments(b.text, b.marks as Mark[] | undefined).map((s) => (s.href ? `${fillPlaceholders(s.text, vars)} (${s.href})` : fillPlaceholders(s.text, vars))).join(""));
    } else if (b.type === "list") lines.push(...b.items.map((it, i) => `${b.style === "ordered" ? `${i + 1}.` : "-"} ${fillPlaceholders(it, vars)}`));
    else if (b.type === "divider") lines.push("---");
  }
  return lines.join("\n");
}

/** Email-safe HTML. Inline styles use the same `%%token%%` placeholders as the other templates. Everything is escaped. */
export function digitalRichToEmailHtml(blocks: readonly PolicyBlock[], vars: RichVars = {}): string {
  const inline = (text: string, marks: readonly Mark[] | undefined) =>
    segments(text, marks)
      .map((s) => {
        let h = esc(fillPlaceholders(s.text, vars));
        if (s.bold) h = `<strong>${h}</strong>`;
        if (s.italic) h = `<em>${h}</em>`;
        if (s.href) h = `<a href="${esc(s.href)}" style="color:%%text%%;text-decoration:underline">${h}</a>`;
        return h;
      })
      .join("");
  const p = "margin:0 0 14px;font-size:%%fs%%;line-height:1.6;color:%%text%%";
  return blocks
    .map((b) => {
      if (b.type === "heading") return `<p style="margin:0 0 8px;font-size:%%fs%%;font-weight:700;color:%%text%%">${esc(fillPlaceholders(b.text, vars))}</p>`;
      if (b.type === "paragraph") return `<p style="${p}">${inline(b.text, b.marks as Mark[] | undefined)}</p>`;
      if (b.type === "list") {
        const tag = b.style === "ordered" ? "ol" : "ul";
        return `<${tag} style="margin:0 0 14px;padding-left:20px;font-size:%%fs%%;line-height:1.6;color:%%text%%">${b.items.map((it) => `<li>${esc(fillPlaceholders(it, vars))}</li>`).join("")}</${tag}>`;
      }
      return `<hr style="border:0;border-top:1px solid %%soft%%;margin:16px 0">`;
    })
    .join("");
}

/** Reads a stored `body_rich` column back into blocks (anything that does not validate is treated as no formatted text). */
export function readDigitalRich(raw: unknown): DigitalRichValue | null {
  try {
    return cleanDigitalRich(raw);
  } catch {
    return null;
  }
}
