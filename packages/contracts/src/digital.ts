import { oc } from "@orpc/contract";
import { z } from "zod";

/**
 * Digital products (ADR-060): store defaults, the deliverables of a product, and what staff do with a buyer's access.
 * The shopper side (library, download) is plain handlers in apps/web.
 */

export const DIGITAL_ASSET_KINDS = ["file", "link", "message", "license"] as const;
export type DigitalAssetKind = (typeof DIGITAL_ASSET_KINDS)[number];

/** Hard ceiling for the store default and per-product overrides; the plan quota (`digital_file_mb`) is separate. */
export const DIGITAL_MAX_DOWNLOAD_LIMIT = 100;
export const DIGITAL_MAX_ACCESS_DAYS = 3650;

/**
 * Formatted text (the same validated block format as policies: headings, paragraphs with bold, italic and https links, lists; never HTML, ADR-010).
 * The contract only checks the envelope: the domain validates every block with the policy validator, and the admin reuses the policy editor.
 */
export const DigitalRichText = z.object({ v: z.literal(1), blocks: z.array(z.any()).max(80) });
export type DigitalRichText = z.infer<typeof DigitalRichText>;
export const DIGITAL_LINK_MODES = ["show", "redirect"] as const;
export type DigitalLinkMode = (typeof DIGITAL_LINK_MODES)[number];

export const DigitalSettings = z.object({
  /** Downloads allowed per file for each purchase; null = unlimited. Default 5 (owner decision 2026-12-06). */
  defaultDownloadLimit: z.number().int().min(1).max(DIGITAL_MAX_DOWNLOAD_LIMIT).nullable().default(5),
  /** Days of access after payment; null = forever. */
  defaultAccessDays: z.number().int().min(1).max(DIGITAL_MAX_ACCESS_DAYS).nullable().default(null),
  /** Shopper must tick the "start now, no returns" box before paying. */
  requireConsent: z.boolean().default(true),
  /** Replaces the default consent sentence when set. */
  consentText: z.string().trim().max(300).default(""),
  /** Email the buyer when access is granted. */
  emailOnDelivery: z.boolean().default(true),
  /** The merchant's own wording for the delivery email. Placeholders: {{name}}, {{order}}, {{product}}, {{store}}. Empty = our default text. */
  deliveryEmail: z
    .object({
      subject: z.string().trim().max(120).default(""),
      body: DigitalRichText.nullable().default(null),
    })
    .default({ subject: "", body: null }),
});
export type DigitalSettings = z.infer<typeof DigitalSettings>;

/** Anything stored that we cannot read means "defaults". */
export function parseDigitalSettings(raw: unknown): DigitalSettings {
  const parsed = DigitalSettings.safeParse(raw ?? {});
  return parsed.success ? parsed.data : DigitalSettings.parse({});
}

/** Per-product overrides stored in `products.digital_settings`; a missing key means "use the store default". */
export const DigitalProductOverrides = z.object({
  downloadLimit: z.number().int().min(1).max(DIGITAL_MAX_DOWNLOAD_LIMIT).nullable().optional(),
  unlimitedDownloads: z.boolean().optional(),
  accessDays: z.number().int().min(1).max(DIGITAL_MAX_ACCESS_DAYS).nullable().optional(),
  lifetimeAccess: z.boolean().optional(),
});
export type DigitalProductOverrides = z.infer<typeof DigitalProductOverrides>;

export const DEFAULT_DIGITAL_CONSENT =
  "I want my digital item delivered now and understand it cannot be returned once access is given.";

/** What the buyer is promised for one line: the product override wins over the store default. Pure. */
export function resolveDigitalTerms(
  store: DigitalSettings,
  product: DigitalProductOverrides | null | undefined,
): { downloadLimit: number | null; accessDays: number | null } {
  const o = product ?? {};
  const downloadLimit = o.unlimitedDownloads ? null : (o.downloadLimit ?? store.defaultDownloadLimit);
  const accessDays = o.lifetimeAccess ? null : (o.accessDays ?? store.defaultAccessDays);
  return { downloadLimit, accessDays };
}

export const DigitalAsset = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable(),
  kind: z.enum(DIGITAL_ASSET_KINDS),
  name: z.string(),
  position: z.number().int(),
  filename: z.string().nullable(),
  mime: z.string().nullable(),
  bytes: z.number().int(),
  url: z.string().nullable(),
  body: z.string().nullable(),
  /** Message: the formatted text. Links: how the address is offered. */
  bodyRich: DigitalRichText.nullable(),
  linkMode: z.enum(DIGITAL_LINK_MODES),
  version: z.number().int(),
  status: z.enum(["active", "archived"]),
  /** Licence pools: how many keys are left and how many were loaded. */
  keysAvailable: z.number().int().nullable(),
  keysTotal: z.number().int().nullable(),
  updatedAt: z.string(),
});
export type DigitalAsset = z.infer<typeof DigitalAsset>;

const AssetName = z.string().trim().min(1).max(120);
/** Only web addresses: a link deliverable is shown to the buyer after purchase (no javascript:, data:, file:). */
const AssetUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => /^https?:\/\/[^\s]+$/i.test(v), "Enter a full web address starting with https://");

export const DigitalAssetCreate = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().default(null),
  kind: z.enum(["link", "message", "license"]),
  name: AssetName,
  url: AssetUrl.optional(),
  body: z.string().trim().max(5000).optional(),
  bodyRich: DigitalRichText.optional(),
  linkMode: z.enum(DIGITAL_LINK_MODES).optional(),
});
export type DigitalAssetCreate = z.infer<typeof DigitalAssetCreate>;

export const DigitalAssetUpdate = z.object({
  id: z.string().uuid(),
  name: AssetName.optional(),
  variantId: z.string().uuid().nullable().optional(),
  url: AssetUrl.optional(),
  body: z.string().trim().max(5000).optional(),
  bodyRich: DigitalRichText.optional(),
  linkMode: z.enum(DIGITAL_LINK_MODES).optional(),
  position: z.number().int().min(0).max(1000).optional(),
});
export type DigitalAssetUpdate = z.infer<typeof DigitalAssetUpdate>;

export const DigitalUploadRequest = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().default(null),
  /** Set to replace an existing file: the old one is archived and this becomes version n+1. */
  replaceAssetId: z.string().uuid().optional(),
  filename: z.string().trim().min(1).max(200),
  mime: z.string().trim().min(1).max(100),
  bytes: z.number().int().min(1),
  name: AssetName.optional(),
});
export type DigitalUploadRequest = z.infer<typeof DigitalUploadRequest>;

export const DigitalUploadTicket = z.object({
  assetId: z.string().uuid(),
  uploadUrl: z.string(),
  headers: z.record(z.string(), z.string()),
  storageKey: z.string(),
  expiresInSeconds: z.number().int(),
});
export type DigitalUploadTicket = z.infer<typeof DigitalUploadTicket>;

export const DigitalEntitlementRow = z.object({
  id: z.string().uuid(),
  orderId: z.string().uuid(),
  orderItemId: z.string().uuid(),
  productTitle: z.string(),
  variantTitle: z.string().nullable(),
  grantedAt: z.string(),
  expiresAt: z.string().nullable(),
  downloadLimit: z.number().int().nullable(),
  extraDownloads: z.number().int(),
  downloadsUsed: z.number().int(),
  lastDownloadAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  revokeReason: z.string().nullable(),
  distinctIps24h: z.number().int(),
  /** True when more than a few different networks used it in a day: a hint to look, never an automatic block. */
  flagged: z.boolean(),
});
export type DigitalEntitlementRow = z.infer<typeof DigitalEntitlementRow>;

export const DigitalDownloadEvent = z.object({
  at: z.string(),
  assetName: z.string(),
  outcome: z.string(),
});

export const DigitalLibraryItem = z.object({
  entitlementId: z.string().uuid(),
  orderNumber: z.string(),
  productTitle: z.string(),
  variantTitle: z.string().nullable(),
  grantedAt: z.string(),
  expiresAt: z.string().nullable(),
  /** active | expired | revoked */
  state: z.enum(["active", "expired", "revoked"]),
  assets: z.array(
    z.object({
      id: z.string().uuid(),
      kind: z.enum(DIGITAL_ASSET_KINDS),
      name: z.string(),
      filename: z.string().nullable(),
      bytes: z.number().int(),
      mime: z.string().nullable(),
      /** Links and messages are returned here once the entitlement is live; files only through the download route. */
      url: z.string().nullable(),
      body: z.string().nullable(),
      bodyRich: DigitalRichText.nullable(),
      linkMode: z.enum(DIGITAL_LINK_MODES),
      licenseKey: z.string().nullable(),
      downloadsLeft: z.number().int().nullable(),
    }),
  ),
});
export type DigitalLibraryItem = z.infer<typeof DigitalLibraryItem>;

export const DigitalUsage = z.object({
  usedBytes: z.number().int(),
  limitMb: z.number().int(),
  maxFileMb: z.number().int(),
  uploadsAvailable: z.boolean(),
});

export const adminDigitalContract = {
  getSettings: oc.route({ method: "GET", path: "/admin/digital/settings" }).output(DigitalSettings),
  updateSettings: oc.route({ method: "PUT", path: "/admin/digital/settings" }).input(DigitalSettings).output(DigitalSettings),
  usage: oc.route({ method: "GET", path: "/admin/digital/usage" }).output(DigitalUsage),
  listAssets: oc
    .route({ method: "GET", path: "/admin/digital/assets" })
    .input(z.object({ productId: z.string().uuid() }))
    .output(z.object({ items: z.array(DigitalAsset), overrides: DigitalProductOverrides })),
  setProductTerms: oc
    .route({ method: "PUT", path: "/admin/digital/product-terms" })
    .input(z.object({ productId: z.string().uuid(), overrides: DigitalProductOverrides }))
    .output(DigitalProductOverrides),
  requestUpload: oc.route({ method: "POST", path: "/admin/digital/assets/upload" }).input(DigitalUploadRequest).output(DigitalUploadTicket),
  finalizeUpload: oc
    .route({ method: "POST", path: "/admin/digital/assets/finalize" })
    .input(z.object({ assetId: z.string().uuid() }))
    .output(DigitalAsset),
  createAsset: oc.route({ method: "POST", path: "/admin/digital/assets" }).input(DigitalAssetCreate).output(DigitalAsset),
  updateAsset: oc.route({ method: "PATCH", path: "/admin/digital/assets/{id}" }).input(DigitalAssetUpdate).output(DigitalAsset),
  deleteAsset: oc
    .route({ method: "DELETE", path: "/admin/digital/assets/{id}" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ ok: z.literal(true) })),
  addLicenseKeys: oc
    .route({ method: "POST", path: "/admin/digital/assets/{assetId}/keys" })
    .input(z.object({ assetId: z.string().uuid(), keys: z.array(z.string().trim().min(3).max(300)).min(1).max(5000) }))
    .output(z.object({ added: z.number().int(), duplicates: z.number().int(), available: z.number().int() })),
  orderEntitlements: oc
    .route({ method: "GET", path: "/admin/digital/orders/{orderId}" })
    .input(z.object({ orderId: z.string().uuid() }))
    .output(z.object({ items: z.array(DigitalEntitlementRow) })),
  downloadLog: oc
    .route({ method: "GET", path: "/admin/digital/entitlements/{id}/log" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ items: z.array(DigitalDownloadEvent) })),
  resend: oc
    .route({ method: "POST", path: "/admin/digital/entitlements/{id}/resend" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ ok: z.literal(true) })),
  resetDownloads: oc
    .route({ method: "POST", path: "/admin/digital/entitlements/{id}/reset" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ ok: z.literal(true) })),
  extend: oc
    .route({ method: "POST", path: "/admin/digital/entitlements/{id}/extend" })
    .input(z.object({ id: z.string().uuid(), days: z.number().int().min(1).max(3650).optional(), extraDownloads: z.number().int().min(0).max(100).optional() }))
    .output(z.object({ ok: z.literal(true) })),
  revoke: oc
    .route({ method: "POST", path: "/admin/digital/entitlements/{id}/revoke" })
    .input(z.object({ id: z.string().uuid(), reason: z.string().trim().min(3).max(200) }))
    .output(z.object({ ok: z.literal(true) })),
  restore: oc
    .route({ method: "POST", path: "/admin/digital/entitlements/{id}/restore" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ ok: z.literal(true) })),
  /** Emails every buyer with live access to the product that its files changed. */
  notifyBuyers: oc
    .route({ method: "POST", path: "/admin/digital/products/{productId}/notify" })
    .input(z.object({ productId: z.string().uuid() }))
    .output(z.object({ queued: z.number().int() })),
};
