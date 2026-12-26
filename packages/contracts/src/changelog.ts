import { oc } from "@orpc/contract";
import { z } from "zod";

/**
 * The product changelog for merchants (ADR-076). Entries are written in Super Admin; the body is plain structured text,
 * never HTML: a line starting "## " is a heading, lines starting "- " are a list, and blank lines separate paragraphs.
 */

export const CHANGELOG_LABELS = ["new", "improved", "fixed"] as const;
export type ChangelogLabel = (typeof CHANGELOG_LABELS)[number];
export const CHANGELOG_LABEL_NAMES: Record<ChangelogLabel, string> = { new: "New", improved: "Improved", fixed: "Fixed" };

export const CHANGELOG_AREAS = ["orders", "products", "inventory", "customers", "marketing", "shipping", "payments", "online_store", "apps", "analytics", "b2b", "settings"] as const;
export type ChangelogArea = (typeof CHANGELOG_AREAS)[number];
export const CHANGELOG_AREA_NAMES: Record<ChangelogArea, string> = {
  orders: "Orders",
  products: "Products",
  inventory: "Inventory",
  customers: "Customers",
  marketing: "Marketing",
  shipping: "Shipping",
  payments: "Payments",
  online_store: "Online store",
  apps: "Apps",
  analytics: "Analytics",
  b2b: "B2B",
  settings: "Settings",
};

export type ChangelogBlock = { type: "heading"; text: string } | { type: "paragraph"; text: string } | { type: "list"; items: string[] };

/** Turns the body text into blocks. Whatever is typed is only ever rendered as text. */
export function parseChangelogBody(body: string): ChangelogBlock[] {
  const blocks: ChangelogBlock[] = [];
  for (const chunk of body.replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    let paragraph: string[] = [];
    let items: string[] = [];
    const flushParagraph = () => {
      if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join(" ") });
      paragraph = [];
    };
    const flushList = () => {
      if (items.length) blocks.push({ type: "list", items });
      items = [];
    };
    for (const line of chunk.split("\n").map((l) => l.trim()).filter(Boolean)) {
      if (line.startsWith("## ")) {
        flushParagraph();
        flushList();
        blocks.push({ type: "heading", text: line.slice(3).trim() });
      } else if (line.startsWith("- ")) {
        flushParagraph();
        items.push(line.slice(2).trim());
      } else {
        flushList();
        paragraph.push(line);
      }
    }
    flushParagraph();
    flushList();
  }
  return blocks;
}

/** A screen inside the merchant admin, such as /orders. Never another site. */
export const ChangelogTryPath = z
  .string()
  .max(200)
  .regex(/^\/(?!\/)[A-Za-z0-9/_-]*$/, "Use an admin address such as /orders");

export const ChangelogEntryInput = z.object({
  title: z.string().trim().min(3).max(120),
  summary: z.string().trim().min(3).max(300),
  body: z.string().max(10_000),
  label: z.enum(CHANGELOG_LABELS),
  area: z.enum(CHANGELOG_AREAS),
  tryPath: ChangelogTryPath.nullable(),
  imageMediaId: z.string().uuid().nullable(),
  imageAlt: z.string().trim().max(200).nullable(),
});
export type ChangelogEntryInput = z.infer<typeof ChangelogEntryInput>;

export const ChangelogEntry = ChangelogEntryInput.extend({
  id: z.string().uuid(),
  slug: z.string(),
  imageUrl: z.string().nullable(),
  /** "scheduled" is published with a date still to come. */
  state: z.enum(["draft", "scheduled", "published"]),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type ChangelogEntry = z.infer<typeof ChangelogEntry>;

const Id = z.object({ id: z.string().uuid() });
const Ok = z.object({ ok: z.literal(true) });

export const platformChangelogContract = {
  list: oc.route({ method: "GET", path: "/platform/changelog" }).output(z.array(ChangelogEntry)),
  create: oc.route({ method: "POST", path: "/platform/changelog" }).input(ChangelogEntryInput).output(Id),
  update: oc.route({ method: "PUT", path: "/platform/changelog/{id}" }).input(ChangelogEntryInput.extend({ id: z.string().uuid() })).output(Ok),
  /** Publishes now, or at `publishAt` when that is in the future. */
  publish: oc.route({ method: "POST", path: "/platform/changelog/{id}/publish" }).input(Id.extend({ publishAt: z.string().datetime({ offset: true }).optional() })).output(Ok),
  unpublish: oc.route({ method: "POST", path: "/platform/changelog/{id}/unpublish" }).input(Id).output(Ok),
  delete: oc.route({ method: "POST", path: "/platform/changelog/{id}/delete" }).input(Id).output(Ok),
};

export const WhatsNew = z.object({
  unread: z.boolean(),
  /** The full changelog site. */
  siteUrl: z.string(),
  entries: z.array(z.object({ slug: z.string(), title: z.string(), summary: z.string(), label: z.enum(CHANGELOG_LABELS), area: z.enum(CHANGELOG_AREAS), publishedAt: z.string(), tryPath: z.string().nullable(), url: z.string() })),
});
export type WhatsNew = z.infer<typeof WhatsNew>;
