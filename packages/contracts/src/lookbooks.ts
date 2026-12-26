import { oc } from "@orpc/contract";
import { z } from "zod";

/** Lookbook app, store admin side (ADR-079). */
const Uuid = z.string().uuid();
const Percent = z.number().min(0).max(100);
export const MAX_LOOKBOOK_ITEMS = 30;
export const MAX_LOOK_PRODUCTS = 8;

export const LookbookKind = z.enum(["looks", "rail"]);
export type LookbookKind = z.infer<typeof LookbookKind>;

/** One styled picture and the products worn in it; `x`/`y` place a dot on the picture, in percent. */
export const LookbookLook = z.object({
  id: Uuid,
  title: z.string().trim().max(100),
  imageMediaId: Uuid,
  products: z
    .array(z.object({ productId: Uuid, x: Percent.optional(), y: Percent.optional() }))
    .max(MAX_LOOK_PRODUCTS),
});
export type LookbookLook = z.infer<typeof LookbookLook>;

/** One garment on the rail. Without a side picture the front one is shown narrow and turned. */
export const LookbookRailItem = z.object({
  id: Uuid,
  productId: Uuid,
  frontMediaId: Uuid,
  sideMediaId: Uuid.optional(),
  backMediaId: Uuid.optional(),
});
export type LookbookRailItem = z.infer<typeof LookbookRailItem>;

export const LookbookSummary = z.object({ id: Uuid, name: z.string(), handle: z.string(), kind: LookbookKind, itemCount: z.number().int(), updatedAt: z.string() });
export type LookbookSummary = z.infer<typeof LookbookSummary>;

export const LookbookDetail = z.object({
  id: Uuid,
  name: z.string(),
  handle: z.string(),
  kind: LookbookKind,
  looks: z.array(LookbookLook),
  rail: z.array(LookbookRailItem),
  /** Titles of the products the items use, for the editor. A deleted product has no entry. */
  products: z.array(z.object({ id: Uuid, title: z.string(), listed: z.boolean() })),
  /** URLs of the pictures the items use. */
  media: z.record(z.string(), z.string()),
});
export type LookbookDetail = z.infer<typeof LookbookDetail>;

const Name = z.string().trim().min(1).max(80);

export const lookbooksContract = {
  list: oc.output(z.object({ active: z.boolean(), lookbooks: z.array(LookbookSummary) })),
  get: oc.input(z.object({ id: Uuid })).output(LookbookDetail),
  create: oc.input(z.object({ name: Name, kind: LookbookKind })).output(LookbookDetail),
  update: oc
    .input(z.object({ id: Uuid, name: Name, looks: z.array(LookbookLook).max(MAX_LOOKBOOK_ITEMS).default([]), rail: z.array(LookbookRailItem).max(MAX_LOOKBOOK_ITEMS).default([]) }))
    .output(LookbookDetail),
  remove: oc.input(z.object({ id: Uuid })).output(z.object({ success: z.literal(true) })),
};
