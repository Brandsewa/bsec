import { oc } from "@orpc/contract";
import { z } from "zod";

/** Marketplace between stores (ADR-080, ADR-081, docs/MARKETPLACE-PLAN.md). */

export const MarketplaceMode = z.enum(["wholesale", "private_label", "dropship"]);
export type MarketplaceMode = z.infer<typeof MarketplaceMode>;
export const PublishableMode = z.enum(["wholesale", "private_label", "dropship"]);

export const MarketplaceJoinPolicy = z.enum(["open", "request"]);
export type MarketplaceJoinPolicy = z.infer<typeof MarketplaceJoinPolicy>;

const Rate = z.object({ base: z.number().int().min(0).max(10_000_000), perExtra: z.number().int().min(0).max(10_000_000) });
/** Courier charge per parcel in paise: the first 500 g, then each further 500 g. */
export const CourierRates = z.object({ sameState: Rate, otherState: Rate });
export type CourierRates = z.infer<typeof CourierRates>;

export const MarketplaceTerms = z.object({
  dispatchDays: z.number().int().min(0).max(90).optional(),
  returns: z.string().max(2000).default(""),
  cancellation: z.string().max(2000).default(""),
  notes: z.string().max(2000).default(""),
  /** Private label only. Paise. */
  setupFee: z.number().int().min(0).max(100_000_000).optional(),
  productionDays: z.number().int().min(0).max(180).optional(),
  /** Dropship only. */
  courier: CourierRates.optional(),
  minCourierDeposit: z.number().int().min(0).max(100_000_000).optional(),
});
export type MarketplaceTerms = z.infer<typeof MarketplaceTerms>;

export const MarketplaceMembershipStatus = z.enum(["requested", "active", "rejected", "blocked", "left"]);
export const MarketplaceSellerStatus = z.enum(["pending", "approved", "rejected", "suspended"]);
export type MarketplaceMembershipStatus = z.infer<typeof MarketplaceMembershipStatus>;
export type MarketplaceSellerStatus = z.infer<typeof MarketplaceSellerStatus>;

const Category = z.object({ code: z.string(), name: z.string() });

export const MarketplaceListingView = z.object({
  id: z.string().uuid(),
  priceListId: z.string().uuid(),
  priceListName: z.string(),
  mode: MarketplaceMode,
  joinPolicy: MarketplaceJoinPolicy,
  status: z.enum(["published", "unpublished"]),
  terms: MarketplaceTerms,
  products: z.number(),
  syncedAt: z.string(), categoryCode: z.string(),
});

export const MarketplaceRequestView = z.object({
  id: z.string().uuid(),
  resellerName: z.string(),
  resellerState: z.string(),
  resellerGstin: z.string().nullable(),
  contactName: z.string(),
  contactEmail: z.string(),
  mode: MarketplaceMode,
  status: MarketplaceMembershipStatus,
  /** A company of the seller already has this GSTIN; approving links it and keeps its price list. */
  existingCompany: z.string().nullable(),
  companyId: z.string().uuid().nullable(),
  createdAt: z.string(),
});

export const MarketplaceReview = z.object({ id: z.string().uuid(), resellerName: z.string(), rating: z.number(), body: z.string(), reply: z.string().nullable(), createdAt: z.string() });

export const MarketplacePurchase = z.object({
  sellerId: z.string().uuid(),
  sellerName: z.string(),
  b2bOrderId: z.string().uuid(),
  number: z.string(),
  stage: z.string(),
  grandTotal: z.number(),
  orderedAt: z.string(),
  units: z.number(),
  missing: z.array(z.string()),
  received: z.boolean(),
  canReceive: z.boolean(),
  canReview: z.boolean(),
  privateLabel: z.boolean(),
  labelStatus: z.string().nullable(),
});

export const LabelStatus = z.enum(["label_sent", "proof_sent", "changes_asked", "approved", "in_production", "ready"]);
export type LabelStatus = z.infer<typeof LabelStatus>;
const LabelFile = z.object({ key: z.string().max(300), name: z.string().max(200) });
const LabelRef = z.object({ sellerId: z.string().uuid(), b2bOrderId: z.string().uuid() });

export const MarketplaceLabel = z.object({
  role: z.enum(["seller", "reseller"]),
  number: z.string(),
  otherName: z.string(),
  setupFee: z.number().nullable(),
  productionDays: z.number().nullable(),
  requirements: z.string(),
  job: z
    .object({
      status: LabelStatus,
      brandName: z.string(),
      contactLine: z.string(),
      notes: z.string(),
      artwork: z.array(LabelFile),
      proof: z.array(LabelFile),
      proofNote: z.string(),
      proofVersion: z.number(),
      changeNote: z.string(),
      approvedAt: z.string().nullable(),
    })
    .nullable(),
});

const Reviews = { average: z.number().nullable(), reviews: z.array(MarketplaceReview) };

export const MarketplacePlatformReview = MarketplaceReview.extend({ sellerName: z.string(), hidden: z.boolean() });

export const MarketplaceSelling = z.object({
  /** This store's own id, as a seller. */
  sellerId: z.string().uuid(),
  /** What is still missing before the store can publish. Empty means ready. */
  missing: z.array(z.string()),
  seller: z
    .object({ displayName: z.string(), about: z.string(), city: z.string(), state: z.string(), status: MarketplaceSellerStatus, reason: z.string().nullable(), storeNumber: z.number() })
    .nullable(),
  priceLists: z.array(z.object({ id: z.string().uuid(), name: z.string() })),
  listings: z.array(MarketplaceListingView),
  requests: z.array(MarketplaceRequestView),
  categories: z.array(Category),
  ...Reviews,
  labelOrders: z.array(z.object({ b2bOrderId: z.string().uuid(), number: z.string(), resellerName: z.string(), status: z.string().nullable() })),
});

export const MarketplaceResult = z.object({
  listingId: z.string().uuid(),
  sellerId: z.string().uuid(),
  sellerName: z.string(),
  storeNumber: z.number(),
  mode: MarketplaceMode,
  joinPolicy: MarketplaceJoinPolicy,
  productId: z.string().uuid(),
  title: z.string(),
  imageUrl: z.string().nullable(),
  categoryCode: z.string(),
  inStock: z.boolean(),
  /** Paise; null when the seller shows prices only after approval. */
  fromPrice: z.number().nullable(),
  minQty: z.number().nullable(),
});

export const MarketplaceSellerProfile = z.object({
  sellerId: z.string().uuid(),
  displayName: z.string(),
  about: z.string(),
  city: z.string(),
  state: z.string(),
  storeNumber: z.number(),
  memberSince: z.string(),
  ...Reviews,
  fssaiNumber: z.string().nullable(),
  listings: z.array(
    z.object({
      id: z.string().uuid(),
      mode: MarketplaceMode,
      joinPolicy: MarketplaceJoinPolicy,
      terms: MarketplaceTerms,
      minOrderValue: z.number().nullable(),
      products: z.array(z.object({ id: z.string().uuid(), title: z.string(), imageUrl: z.string().nullable(), fromPrice: z.number().nullable(), minQty: z.number().nullable(), inStock: z.boolean(), storageDays: z.number().nullable() })),
    }),
  ),
  membership: z.object({ status: MarketplaceMembershipStatus, mode: MarketplaceMode, listingId: z.string().uuid() }).nullable(),
  storeUrl: z.string().nullable(),
});

export const MarketplaceSupplierRow = z.object({
  sellerId: z.string().uuid(),
  sellerName: z.string(),
  storeNumber: z.number(),
  mode: MarketplaceMode,
  status: MarketplaceMembershipStatus,
  listed: z.boolean(),
  storeUrl: z.string().nullable(),
});

export const MarketplaceReviewItem = z.object({
  tenantId: z.string().uuid(),
  storeName: z.string(),
  displayName: z.string(),
  about: z.string(),
  city: z.string(),
  state: z.string(),
  status: MarketplaceSellerStatus,
  reason: z.string().nullable(),
  submittedAt: z.string(),
});

const Ok = z.object({ ok: z.literal(true) });

const DropshipSide = {
  balance: z.number(),
  pending: z.number(),
  reserved: z.number(),
  held: z.array(z.object({ title: z.string(), quantity: z.number(), remaining: z.number(), heldUntil: z.string().nullable(), warning: z.boolean() })),
  dispatches: z.array(
    z.object({ id: z.string().uuid(), orderNumber: z.string(), status: z.enum(["requested", "shipped", "delivered", "returned", "cancelled"]), items: z.string(), shipTo: z.record(z.string(), z.string()), carrier: z.string().nullable(), trackingNumber: z.string().nullable(), charge: z.number().nullable(), restocked: z.boolean(), createdAt: z.string() }),
  ),
  entries: z.array(z.object({ id: z.string().uuid(), kind: z.string(), amount: z.number(), status: z.string(), reference: z.string(), createdAt: z.string() })),
};

export const MarketplaceDropship = z.object({
  buying: z.array(z.object({ sellerId: z.string().uuid(), name: z.string(), minDeposit: z.number().nullable(), yours: z.array(z.object({ orderId: z.string().uuid(), number: z.string(), items: z.string(), waiting: z.boolean(), review: z.boolean() })), ...DropshipSide })),
  selling: z.array(z.object({ resellerId: z.string().uuid(), name: z.string(), toHold: z.array(z.object({ b2bOrderId: z.string().uuid(), number: z.string() })), ...DropshipSide })),
  storage: z.array(z.object({ id: z.string().uuid(), title: z.string(), storageDays: z.number().nullable(), warnDays: z.number().nullable() })),
});
const Paise = z.number().int().positive().max(100_000_000);
const Id = z.object({ id: z.string().uuid() });

export const marketplaceAdminContract = {
  selling: oc.route({ method: "GET", path: "/admin/marketplace/selling" }).output(MarketplaceSelling),
  saveProfile: oc
    .route({ method: "PUT", path: "/admin/marketplace/profile" })
    .input(z.object({ displayName: z.string().min(2).max(120), about: z.string().max(1000).default(""), city: z.string().min(2).max(80), state: z.string().min(2).max(60) }))
    .output(Ok),
  publish: oc
    .route({ method: "POST", path: "/admin/marketplace/listings" })
    .input(z.object({ priceListId: z.string().uuid(), mode: PublishableMode, joinPolicy: MarketplaceJoinPolicy.default("open"), categoryCode: z.string().max(40).default("other"), terms: MarketplaceTerms }))
    .output(z.object({ id: z.string().uuid(), products: z.number() })),
  unpublish: oc.route({ method: "POST", path: "/admin/marketplace/listings/{id}/unpublish" }).input(Id).output(Ok),
  sync: oc.route({ method: "POST", path: "/admin/marketplace/listings/{id}/sync" }).input(Id).output(z.object({ products: z.number() })),
  decide: oc.route({ method: "POST", path: "/admin/marketplace/requests/{id}" }).input(Id.extend({ decision: z.enum(["approve", "reject", "block"]) })).output(Ok),
  search: oc
    .route({ method: "GET", path: "/admin/marketplace/search" })
    .input(z.object({ mode: MarketplaceMode, category: z.string().max(40).optional(), q: z.string().max(100).optional(), page: z.number().int().min(1).max(500).optional() }))
    .output(z.object({ items: z.array(MarketplaceResult), total: z.number(), page: z.number(), pageSize: z.number(), categories: z.array(Category) })),
  seller: oc.route({ method: "GET", path: "/admin/marketplace/sellers/{id}" }).input(Id).output(MarketplaceSellerProfile),
  join: oc.route({ method: "POST", path: "/admin/marketplace/join" }).input(z.object({ sellerId: z.string().uuid(), listingId: z.string().uuid(), acceptTerms: z.literal(true) })).output(z.object({ status: MarketplaceMembershipStatus })),
  leave: oc.route({ method: "POST", path: "/admin/marketplace/leave" }).input(z.object({ sellerId: z.string().uuid() })).output(Ok),
  mySellers: oc.route({ method: "GET", path: "/admin/marketplace/my-sellers" }).output(z.array(MarketplaceSupplierRow)),
  addToStore: oc.route({ method: "POST", path: "/admin/marketplace/add-to-store" }).input(z.object({ sellerId: z.string().uuid(), listingProductIds: z.array(z.string().uuid()).min(1).max(25) })).output(z.object({ added: z.number(), skipped: z.number() })),
  purchases: oc.route({ method: "GET", path: "/admin/marketplace/purchases" }).output(z.array(MarketplacePurchase)),
  receive: oc.route({ method: "POST", path: "/admin/marketplace/receive" }).input(z.object({ sellerId: z.string().uuid(), b2bOrderId: z.string().uuid() })).output(z.object({ units: z.number() })),
  review: oc.route({ method: "POST", path: "/admin/marketplace/reviews" }).input(z.object({ sellerId: z.string().uuid(), b2bOrderId: z.string().uuid(), rating: z.number().int().min(1).max(5), body: z.string().max(1000).default("") })).output(Ok),
  label: oc.route({ method: "GET", path: "/admin/marketplace/labels" }).input(LabelRef).output(MarketplaceLabel),
  labelUpload: oc
    .route({ method: "POST", path: "/admin/marketplace/labels/upload" })
    .input(LabelRef.extend({ mime: z.enum(["application/pdf", "image/jpeg", "image/png"]), bytes: z.number().int().positive().max(5 * 1024 * 1024) }))
    .output(z.object({ key: z.string(), uploadUrl: z.string(), headers: z.record(z.string(), z.string()) })),
  labelSubmit: oc
    .route({ method: "POST", path: "/admin/marketplace/labels/submit" })
    .input(LabelRef.extend({ brandName: z.string().min(1).max(100), contactLine: z.string().max(200).default(""), notes: z.string().max(2000).default(""), artwork: z.array(LabelFile).max(6) }))
    .output(Ok),
  labelProof: oc.route({ method: "POST", path: "/admin/marketplace/labels/proof" }).input(z.object({ b2bOrderId: z.string().uuid(), files: z.array(LabelFile).min(1).max(6), note: z.string().max(1000).default("") })).output(Ok),
  labelDecide: oc.route({ method: "POST", path: "/admin/marketplace/labels/decide" }).input(LabelRef.extend({ version: z.number().int().min(1), decision: z.enum(["approve", "changes"]), note: z.string().max(1000).default("") })).output(Ok),
  labelProduction: oc.route({ method: "POST", path: "/admin/marketplace/labels/production" }).input(z.object({ b2bOrderId: z.string().uuid(), stage: z.enum(["in_production", "ready"]) })).output(Ok),
  labelFile: oc.route({ method: "GET", path: "/admin/marketplace/labels/file" }).input(LabelRef.extend({ key: z.string().max(300) })).output(z.object({ url: z.string() })),
  dropship: oc.route({ method: "GET", path: "/admin/marketplace/dropship" }).output(MarketplaceDropship),
  holdStock: oc.route({ method: "POST", path: "/admin/marketplace/dropship/hold" }).input(z.object({ b2bOrderId: z.string().uuid() })).output(z.object({ units: z.number() })),
  setStorage: oc.route({ method: "PUT", path: "/admin/marketplace/dropship/storage" }).input(z.object({ listingProductId: z.string().uuid(), storageDays: z.number().int().min(1).max(730).nullable(), warnDays: z.number().int().min(1).max(365).nullable() })).output(Ok),
  deposit: oc.route({ method: "POST", path: "/admin/marketplace/dropship/deposits" }).input(z.object({ sellerId: z.string().uuid(), amount: Paise, reference: z.string().min(1).max(100) })).output(Ok),
  decideDeposit: oc.route({ method: "POST", path: "/admin/marketplace/dropship/deposits/{id}" }).input(Id.extend({ decision: z.enum(["confirm", "reject"]) })).output(Ok),
  refundDeposit: oc.route({ method: "POST", path: "/admin/marketplace/dropship/refunds" }).input(z.object({ resellerId: z.string().uuid(), amount: Paise, reference: z.string().min(1).max(100) })).output(Ok),
  releaseStock: oc.route({ method: "POST", path: "/admin/marketplace/dropship/release" }).input(z.object({ sellerId: z.string().uuid() })).output(z.object({ units: z.number() })),
  restockReturn: oc.route({ method: "POST", path: "/admin/marketplace/dropship/parcels/{id}/restock" }).input(Id.extend({ add: z.boolean() })).output(z.object({ units: z.number() })),
  orderSplit: oc.route({ method: "GET", path: "/admin/marketplace/orders/{orderId}/split" }).input(z.object({ orderId: z.string().uuid() })).output(z.object({ lines: z.array(z.object({ orderItemId: z.string().uuid(), units: z.number(), waiting: z.number(), review: z.number(), refunded: z.number() })) })),
  sendRefunded: oc.route({ method: "POST", path: "/admin/marketplace/orders/{orderId}/send" }).input(z.object({ orderId: z.string().uuid(), lines: z.array(z.object({ orderItemId: z.string().uuid(), units: z.number().int().min(0).max(100000) })).max(200) })).output(z.object({ units: z.number() })),
  sendNow: oc.route({ method: "POST", path: "/admin/marketplace/dropship/send" }).output(z.object({ requested: z.number() })),
  shipParcel: oc.route({ method: "POST", path: "/admin/marketplace/dropship/parcels/{id}/ship" }).input(Id.extend({ carrier: z.string().min(1).max(80), trackingNumber: z.string().min(1).max(100), trackingUrl: z.string().url().max(500).optional() })).output(z.object({ charge: z.number() })),
  finishParcel: oc.route({ method: "POST", path: "/admin/marketplace/dropship/parcels/{id}/finish" }).input(Id.extend({ outcome: z.enum(["delivered", "returned"]) })).output(Ok),
  reply: oc.route({ method: "POST", path: "/admin/marketplace/reviews/{id}/reply" }).input(z.object({ id: z.string().uuid(), reply: z.string().max(1000) })).output(Ok),
};

export const platformMarketplaceSellersContract = {
  listReviews: oc.route({ method: "GET", path: "/platform/marketplace-reviews" }).output(z.array(MarketplacePlatformReview)),
  setReviewHidden: oc.route({ method: "POST", path: "/platform/marketplace-reviews/{id}" }).input(z.object({ id: z.string().uuid(), hidden: z.boolean() })).output(Ok),
  listSellers: oc.route({ method: "GET", path: "/platform/marketplace-sellers" }).input(z.object({ status: MarketplaceSellerStatus.optional() }).optional()).output(z.array(MarketplaceReviewItem)),
  review: oc.route({ method: "POST", path: "/platform/marketplace-sellers/{tenantId}" }).input(z.object({ tenantId: z.string().uuid(), decision: z.enum(["approved", "rejected", "suspended"]), reason: z.string().max(500).optional() })).output(Ok),
};
