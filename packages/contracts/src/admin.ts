import { b2bAdminContract } from "./b2b.ts";
import { oc } from "@orpc/contract";
import { marketsContract } from "./markets.ts";
import { appsContract } from "./apps.ts";
import { delhiveryContract } from "./delhivery.ts";
import { bookingsContract } from "./bookings.ts";
import { suppliersContract } from "./suppliers.ts";
import { lookbooksContract } from "./lookbooks.ts";
import { aiContract } from "./ai.ts";
import { WhatsNew } from "./changelog.ts";
import { complianceAdminContract } from "./compliance.ts";
import { marketplaceAdminContract } from "./marketplace.ts";
import { z } from "zod";
import { PublicPlanCompareGroup } from "./plan-content.ts";
import { financeContract } from "./finance.ts";
import { analyticsContract } from "./analytics.ts";
import { ConsentSettings } from "./consent.ts";
import { blogContract } from "./blog.ts";
import { adminWishlistContract } from "./wishlist.ts";
import { adminSavedFormsContract } from "./saved-forms.ts";
import { adminDigitalContract } from "./digital.ts";
import { adminSearchContract } from "./search.ts";
import { storeNotificationsContract } from "./notifications.ts";
import { UNIT_SYSTEMS, WEIGHT_UNITS } from "./units.ts";
import { DiscountAppliesTo, DiscountEligibility, DiscountRules } from "./discount-rules.ts";

// --- Existing M1 Models ---
export const Membership = z.object({
  id: z.string(),
  userId: z.string(),
  roleId: z.string(),
  status: z.string(),
  createdAt: z.string().optional(),
  email: z.string().optional(),
  name: z.string().optional(),
  roleName: z.string().optional(),
});
export type Membership = z.infer<typeof Membership>;

export const StaffInvitation = z.object({
  id: z.string(),
  email: z.string(),
  roleId: z.string(),
  expiresAt: z.string().optional(),
  /** Only present on the response to creating an invitation: the raw token is shown once and never stored. */
  token: z.string().optional(),
  acceptedAt: z.string().nullable().optional(),
  /** Only on creation: true when the invitation email was queued for sending. */
  emailQueued: z.boolean().optional(),
});
export type StaffInvitation = z.infer<typeof StaffInvitation>;

export const StoreRole = z.object({
  id: z.string(),
  name: z.string(),
  permissions: z.array(z.string()),
  memberCount: z.number(),
  editable: z.boolean(),
  assignable: z.boolean(),
});
export type StoreRole = z.infer<typeof StoreRole>;

/** Segment rules (Customers Segments PLAN §3): validated strictly again in the domain service. */
export const SegmentRulesInput = z.object({
  match: z.enum(["all", "any"]),
  conditions: z
    .array(z.object({ field: z.string(), op: z.string(), value: z.unknown() }))
    .min(1)
    .max(10),
});
export type SegmentRulesInput = z.infer<typeof SegmentRulesInput>;

const SegmentSummary = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  kind: z.enum(["manual", "automatic"]),
  isPreset: z.boolean(),
  memberCount: z.number(),
  countedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const SegmentDetail = SegmentSummary.extend({
  rules: SegmentRulesInput.nullable(),
});

const SegmentCreateInput = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(200).optional(),
  kind: z.enum(["manual", "automatic"]),
  rules: SegmentRulesInput.optional(),
  isPreset: z.boolean().optional(),
});

export const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/**
 * Curated IANA identifiers for the store timezone selector (V1; the selector is a controlled list,
 * not free text, per the Settings rebuild prompt §D). `Asia/Kolkata` is the platform default.
 */
export const STORE_TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Karachi",
  "Asia/Dhaka",
  "Asia/Kathmandu",
  "Asia/Colombo",
  "Asia/Dubai",
  "Asia/Muscat",
  "Asia/Riyadh",
  "Asia/Qatar",
  "Asia/Kuwait",
  "Asia/Bangkok",
  "Asia/Jakarta",
  "Asia/Singapore",
  "Asia/Hong_Kong",
  "Asia/Shanghai",
  "Asia/Taipei",
  "Asia/Manila",
  "Asia/Kuala_Lumpur",
  "Asia/Seoul",
  "Asia/Tokyo",
  "Asia/Tehran",
  "Asia/Jerusalem",
  "Australia/Perth",
  "Australia/Adelaide",
  "Australia/Brisbane",
  "Australia/Sydney",
  "Australia/Melbourne",
  "Pacific/Auckland",
  "Europe/Istanbul",
  "Europe/Moscow",
  "Europe/London",
  "Europe/Dublin",
  "Europe/Lisbon",
  "Europe/Madrid",
  "Europe/Paris",
  "Europe/Brussels",
  "Europe/Amsterdam",
  "Europe/Berlin",
  "Europe/Zurich",
  "Europe/Rome",
  "Europe/Stockholm",
  "Europe/Warsaw",
  "America/New_York",
  "America/Toronto",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Vancouver",
  "America/Mexico_City",
  "America/Sao_Paulo",
  "UTC",
] as const;

export const STORE_TIMEZONE_SET: ReadonlySet<string> = new Set(STORE_TIMEZONES);

/** The store timezone must be one of the curated IANA identifiers. */
export const StoreTimezone = z.string().refine((v) => STORE_TIMEZONE_SET.has(v), {
  message: "Choose a time zone from the list",
});
export type StoreTimezone = z.infer<typeof StoreTimezone>;

export const StoreAddress = z.object({
  /** ISO 3166-1 alpha-2. V1 is India-only; the editor sends "IN" and the domain defaults it on save. */
  countryCode: z.string().length(2).optional(),
  line1: z.string().max(200).optional(),
  line2: z.string().max(200).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  pincode: z.string().max(12).optional(),
});
export type StoreAddress = z.infer<typeof StoreAddress>;

export const StoreSettings = z.object({
  tenantId: z.string(),
  storeName: z.string(),
  currency: z.string(),
  timezone: z.string(),
  country: z.string().optional(),
  unitSystem: z.enum(UNIT_SYSTEMS).default("metric"),
  weightUnit: z.enum(WEIGHT_UNITS).default("kg"),
  legalName: z.string().nullable().optional(),
  supportEmail: z.string().nullable().optional(),
  supportPhone: z.string().nullable().optional(),
  address: StoreAddress.nullable().optional(),
  orderPrefix: z.string().optional(),
  cod: z.object({ enabled: z.boolean(), feePaise: z.number().int().min(0) }).optional(),
  autoPublishReviews: z.boolean().default(false),
  tax: z
    .object({
      gstin: z.string().nullable(),
      sellerState: z.string().nullable(),
      pricesIncludeTax: z.boolean(),
    })
    .optional(),
});
export type StoreSettings = z.infer<typeof StoreSettings>;

/**
 * Server-verified readiness snapshot for the Settings Overview (one narrow read model; the SPA must not
 * query database-like endpoints separately). Facts are derived from the real sources of truth
 * (store_status, store_settings.checkout, shipping zones/rates, products, domains, plans/subscriptions),
 * never from the mere existence of a settings row.
 */
export const SettingsOverviewAction = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  /** Route to fix the condition. Null when no in-app page exists yet (explained in `description`). */
  href: z.string().nullable(),
  kind: z.enum(["required", "informational"]),
});
export type SettingsOverviewAction = z.infer<typeof SettingsOverviewAction>;

export const SettingsOverview = z.object({
  storeStatus: z.object({
    mode: z.enum(["live", "coming_soon", "maintenance", "password"]),
    /** Safe shopper-facing link built from the tenant's primary active domain (or platform subdomain). */
    storefrontUrl: z.string().nullable(),
  }),
  payments: z.object({
    codEnabled: z.boolean(),
    onlinePaymentAvailable: z.boolean(),
  }),
  shipping: z.object({
    hasDefaultRate: z.boolean(),
  }),
  products: z.object({
    hasProducts: z.boolean(),
  }),
  domains: z.object({
    hasCustomDomain: z.boolean(),
    storefrontHostname: z.string().nullable(),
  }),
  /** Null when no plan/subscription data is available; the card is omitted rather than faked. */
  plan: z
    .object({
      name: z.string(),
      status: z.string(),
      interval: z.string(),
    })
    .nullable(),
  onboarding: z.object({
    steps: z.record(z.string(), z.boolean()),
    completedCount: z.number().int(),
    totalCount: z.number().int(),
    dismissed: z.boolean(),
    allCompleted: z.boolean(),
  }),
  actions: z.array(SettingsOverviewAction),
  quickLinks: z.array(
    z.object({
      href: z.string(),
      label: z.string(),
    }),
  ),
});
export type SettingsOverview = z.infer<typeof SettingsOverview>;

export const SettingsActivityDiffEntry = z.object({
  before: z.unknown(),
  after: z.unknown(),
});
export type SettingsActivityDiffEntry = z.infer<typeof SettingsActivityDiffEntry>;

export const SettingsActivityItem = z.object({
  id: z.string().uuid(),
  action: z.string(),
  area: z.string(),
  actorType: z.string(),
  actorId: z.string().uuid().nullable(),
  actorEmail: z.string().nullable(),
  targetType: z.string(),
  targetId: z.string(),
  diff: z.record(z.string(), SettingsActivityDiffEntry).nullable(),
  createdAt: z.string(),
});
export type SettingsActivityItem = z.infer<typeof SettingsActivityItem>;

export const ListSettingsActivityInput = z.object({
  area: z.string().optional(),
  actorId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(50),
  offset: z.number().int().min(0).default(0),
});
export type ListSettingsActivityInput = z.infer<typeof ListSettingsActivityInput>;
export type ListSettingsActivityArgs = z.input<typeof ListSettingsActivityInput>;

export const ListSettingsActivityOutput = z.object({
  items: z.array(SettingsActivityItem),
  total: z.number().int(),
});
export type ListSettingsActivityOutput = z.infer<typeof ListSettingsActivityOutput>;

export const TrackingSettings = z.object({
  enabled: z.boolean(),
  lookup: z.enum(["either", "email", "phone"]),
  showTimeline: z.boolean(),
  showCarrierDetails: z.boolean(),
  estimatedDeliveryDays: z.number().int().min(1).max(60).nullable(),
  message: z.string().max(300),
  notifyByDefault: z.boolean(),
  carriers: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(40),
        urlTemplate: z.string().trim().max(300).refine((v) => v === "" || /^https?:\/\/\S+$/i.test(v), "Use a full link starting with http:// or https://"),
      }),
    )
    .max(20),
});
export type TrackingSettings = z.infer<typeof TrackingSettings>;

/** The profit card of one order, in the store's currency (minor units). */
export const OrderProfit = z.object({
  currency: z.string(),
  /** What the customer paid, tax and shipping included, less refunds (owner decision 2026-12-16: the margin is tax-inclusive). */
  revenue: z.number(),
  productCost: z.number(),
  /** What shipping cost the store: the shipping charged plus the shipping adjustment, never below 0. */
  shippingCost: z.number(),
  /** Shipping the customer was charged, tax included. */
  shippingCharged: z.number(),
  /** Internal only: signed correction to the shipping charged (negative when it really cost less). Never shown to the customer. */
  shippingAdjustment: z.number(),
  extraCosts: z.number(),
  profit: z.number(),
  /** null when there is no revenue to compare against. */
  marginPercent: z.number().nullable(),
  /** The money has not arrived yet. */
  projected: z.boolean(),
  /** Lines with no cost price anywhere, so profit is overstated. */
  missingCostItems: z.number(),
  /** Lines costed at the product's current cost because none was saved with the order. */
  estimatedCostItems: z.number(),
  /** Costs recorded as expenses before adjustments existed; still counted, and listed beside the adjustments. */
  costs: z.array(z.object({ id: z.string().uuid(), category: z.string(), label: z.string().nullable(), amount: z.number() })),
  /** Internal, signed adjustments (positive adds to the costs). Never shown to the customer. */
  adjustments: z.array(z.object({ id: z.string().uuid(), type: z.enum(["shipping", "damage_claims", "other"]), amount: z.number(), remarks: z.string(), createdAt: z.string() })),
});
export type OrderProfit = z.infer<typeof OrderProfit>;

export const OrderSettings = z.object({
  prefix: z.string().max(10).regex(/^[A-Za-z0-9#\-_/]*$/, "Prefix can only contain letters, numbers, and # - _ /"),
  stockHoldMinutes: z.number().int().min(5).max(120).default(30),
  minimumOrderPaise: z.number().int().min(0).max(10_000_00).default(0),
  refundApprovalAbovePaise: z.number().int().min(0),
  tracking: TrackingSettings,
});
export type OrderSettings = z.infer<typeof OrderSettings>;

export const UpdateOrderSettingsInput = z.object({
  prefix: z.string().max(10).regex(/^[A-Za-z0-9#\-_/]*$/, "Prefix can only contain letters, numbers, and # - _ /").optional(),
  stockHoldMinutes: z.number().int().min(5).max(120).optional(),
  minimumOrderPaise: z.number().int().min(0).max(10_000_00).optional(),
  refundApprovalAbovePaise: z.number().int().min(0).max(100_000_000_00).optional(),
  tracking: TrackingSettings.optional(),
});
export type UpdateOrderSettingsInput = z.infer<typeof UpdateOrderSettingsInput>;

// Settings Rebuild Phase 4: Checkout Settings
export const AbandonedCheckoutStep = z.object({
  delayHours: z.number().int().min(1).max(720),
  /** Plain text only (ADR-074). Empty = the built-in wording. */
  subject: z.string().trim().max(150).optional(),
  message: z.string().trim().max(1000).optional(),
  /** An existing code from Discounts, shown in the email and applied when the cart is restored. */
  discountCode: z.string().trim().max(60).optional(),
});
export type AbandonedCheckoutStep = z.infer<typeof AbandonedCheckoutStep>;

export const SettingsUpdateView = z.object({
  /** An update is on offer for this store: the platform has opened it and some new features are still off. */
  available: z.boolean(),
  /** Only the store owner can apply it; everyone else sees nothing. */
  canApply: z.boolean(),
  features: z.array(z.object({ key: z.string(), label: z.string() })),
});
export type SettingsUpdateView = z.infer<typeof SettingsUpdateView>;

const PaymentLogo = z.object({ url: z.string().min(1).max(2000), alt: z.string().max(80).default("") });
const PaymentOptionDisplay = z.object({
  title: z.string().max(80).default(""),
  subtitle: z.string().max(160).default(""),
  logos: z.array(PaymentLogo).max(6).default([]),
});
/** Wording of the checkout's shipping and payment sections, and per-gateway payment text and logos. */
export const CheckoutDisplay = z.object({
  shippingTitle: z.string().min(1).max(80).default("Shipping Method"),
  shippingFreeLabel: z.string().min(1).max(40).default("Free"),
  paymentTitle: z.string().min(1).max(80).default("Payment Method"),
  payment: z.record(z.string(), PaymentOptionDisplay).default({}),
});
export type CheckoutDisplay = z.infer<typeof CheckoutDisplay>;

export const CheckoutSettings = z.object({
  v: z.literal(1).default(1),
  guestCheckout: z.boolean().default(true),
  accountCreation: z.enum(["none", "after_completed_order"]).default("after_completed_order"),
  phoneRequired: z.boolean().default(true),
  addressLine2: z.enum(["hidden", "optional"]).default("optional"),
  companyName: z.enum(["hidden", "optional"]).default("hidden"),
  marketingEmail: z.object({
    enabled: z.boolean().default(false),
    label: z.string().min(1).max(120).default("Keep me updated on news and exclusive offers"),
  }),
  termsConsent: z
    .object({
      enabled: z.boolean().default(false),
    })
    .optional(),
  abandoned: z.object({
    detectAfterMinutes: z.number().int().min(15).max(10080).default(60),
    recoveryEnabled: z.boolean().default(false),
    steps: z.array(AbandonedCheckoutStep).max(3).default([]),
  }),
  display: CheckoutDisplay.default({ shippingTitle: "Shipping Method", shippingFreeLabel: "Free", paymentTitle: "Payment Method", payment: {} }),
  updatedAt: z.string().optional(),
});
export type CheckoutSettings = z.infer<typeof CheckoutSettings>;

export const UpdateCheckoutSettingsInput = z.object({
  guestCheckout: z.boolean().optional(),
  accountCreation: z.enum(["none", "after_completed_order"]).optional(),
  phoneRequired: z.boolean().optional(),
  addressLine2: z.enum(["hidden", "optional"]).optional(),
  companyName: z.enum(["hidden", "optional"]).optional(),
  marketingEmail: z.object({
    enabled: z.boolean(),
    label: z.string().min(1).max(120),
  }).optional(),
  termsConsent: z
    .object({
      enabled: z.boolean(),
    })
    .optional(),
  abandoned: z.object({
    detectAfterMinutes: z.number().int().min(15).max(10080),
    recoveryEnabled: z.boolean(),
    steps: z.array(AbandonedCheckoutStep).max(3),
  }).optional(),
  /** Only the keys sent change; `payment` entries replace that gateway's text and logos (send empty values to clear). */
  display: z
    .object({
      shippingTitle: z.string().min(1).max(80).optional(),
      shippingFreeLabel: z.string().min(1).max(40).optional(),
      paymentTitle: z.string().min(1).max(80).optional(),
      payment: z.record(z.string(), PaymentOptionDisplay).optional(),
    })
    .optional(),
  expectedUpdatedAt: z.string().optional(),
});
export type UpdateCheckoutSettingsInput = z.infer<typeof UpdateCheckoutSettingsInput>;

// Settings Rebuild Phase 4: Customer Account Settings
export const CustomerAccountSettings = z.object({
  id: z.string(),
  showSignInLinks: z.boolean(),
  emailPasswordEnabled: z.boolean(),
  phoneOtpEnabled: z.boolean(),
  allowSelfServeReturns: z.boolean(),
  allowSelfServeCancellation: z.boolean(),
  version: z.number(),
  updatedAt: z.string(),
  createdAt: z.string(),
});
export type CustomerAccountSettings = z.infer<typeof CustomerAccountSettings>;

export const UpdateCustomerAccountSettingsInput = z.object({
  showSignInLinks: z.boolean().optional(),
  emailPasswordEnabled: z.boolean().optional(),
  phoneOtpEnabled: z.boolean().optional(),
  allowSelfServeReturns: z.boolean().optional(),
  allowSelfServeCancellation: z.boolean().optional(),
  expectedVersion: z.number().optional(),
});
export type UpdateCustomerAccountSettingsInput = z.infer<typeof UpdateCustomerAccountSettingsInput>;

export const OrderStats = z.object({
  totalOrders: z.number().int(),
  openOrders: z.number().int(),
  paidOrders: z.number().int(),
  totalRevenue: z.number().int(),
  avgOrderValue: z.number().int(),
});
export type OrderStats = z.infer<typeof OrderStats>;

export const PreorderListItem = z.object({
  id: z.string().uuid(),
  number: z.string(),
  customerEmail: z.string().nullable(),
  customerPhone: z.string().nullable(),
  customerName: z.string().nullable(),
  status: z.string(),
  paymentStatus: z.string(),
  fulfillmentStatus: z.string(),
  grandTotal: z.number(),
  placedAt: z.string(),
  shipsOn: z.string(),
  preorderReleasedAt: z.string().nullable(),
  itemsCount: z.number(),
  preorderItemsCount: z.number(),
  firstItemTitle: z.string().nullable(),
});
export type PreorderListItem = z.infer<typeof PreorderListItem>;

export const PreorderStats = z.object({
  openPreorders: z.number().int(),
  readyToShip: z.number().int(),
  dueNext14Days: z.number().int(),
  overdue: z.number().int(),
});
export type PreorderStats = z.infer<typeof PreorderStats>;

export const FeatureFlagItem = z.object({
  key: z.string(),
  enabled: z.boolean(),
});
export type FeatureFlagItem = z.infer<typeof FeatureFlagItem>;

// --- M2 Catalog Schemas ---
export const ProductVariant = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  sku: z.string(),
  barcode: z.string().nullable().optional(),
  title: z.string(),
  optionValues: z.record(z.string(), z.string()).nullable().optional(),
  price: z.number(), // minor units / paise
  compareAtPrice: z.number().nullable().optional(),
  costPrice: z.number().nullable().optional(),
  weightGrams: z.number().nullable().optional(),
  dimensions: z.record(z.string(), z.unknown()).nullable().optional(),
  trackInventory: z.boolean(),
  allowBackorder: z.boolean(),
  preorderEnabled: z.boolean().default(false),
  preorderShipsOn: z.string().nullable().optional(),
  preorderMessage: z.string().nullable().optional(),
  position: z.number(),
  imageMediaId: z.string().uuid().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProductVariant = z.infer<typeof ProductVariant>;

export const ProductOption = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  name: z.string(),
  position: z.number(),
  values: z.array(z.string()),
});
export type ProductOption = z.infer<typeof ProductOption>;

export const ProductMedia = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  mediaId: z.string().uuid(),
  position: z.number(),
  isPrimary: z.boolean(),
  url: z.string().optional(),
  alt: z.string().nullable().optional(),
  kind: z.enum(["image", "video", "document"]).default("image"),
});
export type ProductMedia = z.infer<typeof ProductMedia>;

export const Product = z.object({
  id: z.string().uuid(),
  /** Per-store running number; shown as BCPID-<n>. Null only for rows created before the backfill ran. */
  productNumber: z.number().int().nullable().optional(),
  title: z.string(),
  slug: z.string(),
  status: z.enum(["draft", "active", "unlisted", "archived"]),
  descriptionJson: z.unknown().nullable().optional(),
  shortDescription: z.string().nullable().optional(),
  brandId: z.string().uuid().nullable().optional(),
  productType: z.string().nullable().optional(),
  tags: z.array(z.string()),
  seo: z.unknown().nullable().optional(),
  taxClassId: z.string().uuid().nullable().optional(),
  hsn: z.string().nullable().optional(),
  requiresShipping: z.boolean(),
  kind: z.enum(["physical", "digital"]).default("physical"),
  isFeatured: z.boolean(),
  publishedAt: z.string().nullable().optional(),
  priceOnRequest: z.boolean().default(false),
  returnable: z.boolean().default(true),
  ratingAvg: z.string(),
  ratingCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** List summaries (paise / units). Present on list results. */
  variantCount: z.number().optional(),
  priceMin: z.number().nullable().optional(),
  priceMax: z.number().nullable().optional(),
  stock: z.number().optional(),
  preorderStatus: z.enum(["active", "passed"]).nullable().optional(),
  primaryCategoryId: z.string().uuid().nullable().optional(),
  primaryCategoryName: z.string().nullable().optional(),
  /** Featured (first) image, on list results only. */
  imageUrl: z.string().nullable().optional(),
});
export type Product = z.infer<typeof Product>;

export const ProductDetail = Product.extend({
  options: z.array(ProductOption),
  variants: z.array(ProductVariant),
  media: z.array(ProductMedia),
  extraCategoryIds: z.array(z.string().uuid()).default([]),
  collectionIds: z.array(z.string().uuid()).default([]),
});
export type ProductDetail = z.infer<typeof ProductDetail>;

export const CategorySeo = z.object({
  title: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
});
export type CategorySeo = z.infer<typeof CategorySeo>;

export const Category = z.object({
  id: z.string().uuid(),
  parentId: z.string().uuid().nullable().optional(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable().optional(),
  /** Long, formatted description shown below the product list. */
  descriptionJson: z.lazy(() => RichDescription).nullable().optional(),
  imageMediaId: z.string().uuid().nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  position: z.number(),
  path: z.string().optional(),
  isActive: z.boolean(),
  isFeatured: z.boolean(),
  /** Same model as collections: manual (assigned products) or automated (rules). */
  type: z.enum(["manual", "automated"]).default("manual"),
  match: z.enum(["all", "any"]).default("all"),
  rules: z.array(z.lazy(() => CollectionRule)).nullable().optional(),
  /** Default product order on the category page. */
  sortOrder: z.string().default("manual"),
  seo: CategorySeo.nullable().optional(),
  productCount: z.number().int().optional(),
  childrenCount: z.number().int().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Category = z.infer<typeof Category>;

/** One category with its assigned products, in order (manual categories). */
export const CategoryDetail = Category.extend({
  productIds: z.array(z.string().uuid()).default([]),
  products: z
    .array(
      z.object({
        id: z.string().uuid(),
        title: z.string(),
        slug: z.string(),
        status: z.string(),
        imageUrl: z.string().nullable().optional(),
        priceMin: z.number().nullable().optional(),
      }),
    )
    .optional(),
});
export type CategoryDetail = z.infer<typeof CategoryDetail>;

export const CategoryStats = z.object({
  total: z.number().int(),
  active: z.number().int(),
  inactive: z.number().int(),
  parents: z.number().int(),
  productsAssigned: z.number().int(),
});
export type CategoryStats = z.infer<typeof CategoryStats>;

export const CollectionRule = z.object({
  field: z.enum(["tag", "product_type", "brand", "category", "collection", "price", "in_stock", "title"]),
  operator: z.enum([
    "equals",
    "not_equals",
    "contains",
    "not_contains",
    "greater_than",
    "less_than",
    "is_set",
    "is_not_set",
  ]),
  value: z.unknown(),
});
export type CollectionRule = z.infer<typeof CollectionRule>;

export const CollectionSeo = z.object({
  title: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
});
export type CollectionSeo = z.infer<typeof CollectionSeo>;

export const Collection = z.object({
  id: z.string().uuid(),
  title: z.string(),
  slug: z.string(),
  description: z.string().nullable().optional(),
  /** Long, formatted description shown below the product list. */
  descriptionJson: z.lazy(() => RichDescription).nullable().optional(),
  imageMediaId: z.string().uuid().nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  type: z.enum(["manual", "automated"]),
  match: z.enum(["all", "any"]),
  rules: z.array(CollectionRule).nullable().optional(),
  sortOrder: z.string(),
  published: z.boolean(),
  indexable: z.boolean(),
  seo: CollectionSeo.nullable().optional(),
  productCount: z.number().int().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Collection = z.infer<typeof Collection>;

export const CollectionStats = z.object({
  total: z.number().int(),
  active: z.number().int(),
  draft: z.number().int(),
  manual: z.number().int(),
  automated: z.number().int(),
  indexable: z.number().int(),
});
export type CollectionStats = z.infer<typeof CollectionStats>;

export const CollectionDetail = Collection.extend({
  seo: CollectionSeo.nullable().optional(),
  productIds: z.array(z.string().uuid()),
  products: z
    .array(
      z.object({
        id: z.string().uuid(),
        title: z.string(),
        slug: z.string(),
        status: z.string(),
        imageUrl: z.string().nullable().optional(),
        priceMin: z.number().nullable().optional(),
      }),
    )
    .optional(),
});
export type CollectionDetail = z.infer<typeof CollectionDetail>;

export const BrandStats = z.object({
  total: z.number().int(),
  used: z.number().int(),
  unused: z.number().int(),
});
export type BrandStats = z.infer<typeof BrandStats>;

export const Brand = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  logoMediaId: z.string().uuid().nullable().optional(),
  logoUrl: z.string().nullable().optional(),
  productCount: z.number().int().optional(),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
});
export type Brand = z.infer<typeof Brand>;

export const LocationAddress = z.object({
  line1: z.string().optional(),
  line2: z.string().nullable().optional(),
  city: z.string().optional(),
  stateCode: z.string().optional(),
  countryCode: z.string().default("IN"),
});
export type LocationAddress = z.infer<typeof LocationAddress>;

export const Location = z.object({
  id: z.string().uuid(),
  name: z.string(),
  address: LocationAddress.nullable().optional(),
  pincode: z.string().nullable().optional(),
  isDefault: z.boolean(),
  isActive: z.boolean(),
  stockCount: z.number().int().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Location = z.infer<typeof Location>;

export const LocationStats = z.object({
  total: z.number().int(),
  active: z.number().int(),
  inactive: z.number().int(),
});
export type LocationStats = z.infer<typeof LocationStats>;

// --- M2 Inventory Schemas ---
export const InventoryLevelItem = z.object({
  /** The stock row id, or "variantId:locationId" for a variant that has never had stock. */
  id: z.string(),
  variantId: z.string().uuid(),
  locationId: z.string().uuid(),
  onHand: z.number(),
  reserved: z.number(),
  available: z.number(),
  variantSku: z.string().optional(),
  variantTitle: z.string().optional(),
  productTitle: z.string().optional(),
  locationName: z.string().optional(),
});
export type InventoryLevelItem = z.infer<typeof InventoryLevelItem>;

// --- M2 Media Schemas & Quotas (MEDIA-LIBRARY-PLAN §4, §7) ---
export const MediaKindSchema = z.enum(["image", "video", "document"]);
export type MediaKind = z.infer<typeof MediaKindSchema>;

export interface AllowedMediaType {
  mime: string;
  kind: MediaKind;
  extensions: readonly string[];
}

export const ALLOWED_MEDIA_TYPES: readonly AllowedMediaType[] = [
  // Images
  { mime: "image/jpeg", kind: "image", extensions: ["jpg", "jpeg"] },
  { mime: "image/png", kind: "image", extensions: ["png"] },
  { mime: "image/webp", kind: "image", extensions: ["webp"] },
  { mime: "image/avif", kind: "image", extensions: ["avif"] },
  { mime: "image/gif", kind: "image", extensions: ["gif"] },
  // Videos
  { mime: "video/mp4", kind: "video", extensions: ["mp4"] },
  { mime: "video/webm", kind: "video", extensions: ["webm"] },
  { mime: "video/quicktime", kind: "video", extensions: ["mov"] },
  // Documents
  { mime: "application/pdf", kind: "document", extensions: ["pdf"] },
  { mime: "text/csv", kind: "document", extensions: ["csv"] },
  { mime: "text/plain", kind: "document", extensions: ["txt"] },
  {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    kind: "document",
    extensions: ["docx"],
  },
  {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    kind: "document",
    extensions: ["xlsx"],
  },
  {
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    kind: "document",
    extensions: ["pptx"],
  },
] as const;

export const MEDIA_ACCEPT_ATTRIBUTE = ALLOWED_MEDIA_TYPES.map((t) => t.mime).join(",");

export const MediaUsageReference = z.object({
  ownerType: z.string(),
  ownerId: z.string().uuid(),
  field: z.string(),
  label: z.string(),
  adminPath: z.string(),
});
export type MediaUsageReference = z.infer<typeof MediaUsageReference>;

export const MediaItem = z.object({
  id: z.string().uuid(),
  kind: MediaKindSchema.default("image"),
  mime: z.string(),
  filename: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  alt: z.string().nullable().optional(),
  caption: z.string().nullable().optional(),
  bytes: z.number(),
  width: z.number().nullable().optional(),
  height: z.number().nullable().optional(),
  durationMs: z.number().nullable().optional(),
  focalX: z.number().nullable().optional(),
  focalY: z.number().nullable().optional(),
  dominantColor: z.string().nullable().optional(),
  derivatives: z.record(z.string(), z.any()).nullable().optional(),
  sha256: z.string().nullable().optional(),
  url: z.string().optional(),
  thumbnailUrl: z.string().nullable().optional(),
  status: z.enum(["ready", "trashed"]).default("ready"),
  trashedAt: z.string().nullable().optional(),
  usageCount: z.number().int().default(0),
  uploadedBy: z.string().uuid().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
  // Compatibility fields
  storageKey: z.string().optional(),
  storageConnectionId: z.string().uuid().nullable().optional(),
  cfImageId: z.string().nullable().optional(),
  folder: z.string().optional(),
});
export type MediaItem = z.infer<typeof MediaItem>;

export const MediaDetailItem = MediaItem.extend({
  usages: z.array(MediaUsageReference),
});
export type MediaDetailItem = z.infer<typeof MediaDetailItem>;

export const MediaUsageReport = z.object({
  usedBytes: z.number(),
  limitBytes: z.number(),
  trashedBytes: z.number(),
  fileCount: z.number(),
  limits: z.object({
    image: z.number(),
    video: z.number(),
    document: z.number(),
  }),
});
export type MediaUsageReport = z.infer<typeof MediaUsageReport>;

export const PresignedUploadResponse = z.object({
  uploadUrl: z.string(),
  storageKey: z.string(),
  headers: z.record(z.string(), z.string()),
  method: z.enum(["PUT", "POST"]).optional().default("PUT"),
});
export type PresignedUploadResponse = z.infer<typeof PresignedUploadResponse>;

// --- M2 Branding Schemas ---
export const StorefrontStatus = z.object({
  mode: z.enum(["live", "coming_soon", "maintenance", "password"]),
  headline: z.string().nullable(),
  showCountdown: z.boolean(),
  collectEmails: z.boolean(),
  launchAt: z.string().nullable(),
  hasPassword: z.boolean(),
  backgroundMediaId: z.string().uuid().nullable().optional(),
  maintenanceStartsAt: z.string().nullable().optional(),
  maintenanceEndsAt: z.string().nullable().optional(),
  modeBeforeMaintenance: z.string().nullable().optional(),
  maintenanceAllowStaffPreview: z.boolean().optional(),
  /** Mirrors seo_settings.indexing_enabled (inverted): the "discourage search engines" switch for a live store. */
  hideFromSearchEngines: z.boolean().optional(),
});

export type StorefrontStatus = z.infer<typeof StorefrontStatus>;

export const StoreStatusTransitionItem = z.object({
  id: z.string(),
  fromMode: z.string(),
  toMode: z.string(),
  reason: z.enum(["manual", "scheduled_start", "scheduled_end", "watchdog_restore", "platform"]),
  actorType: z.string(),
  actorId: z.string().nullable(),
  at: z.string(),
});
export type StoreStatusTransitionItem = z.infer<typeof StoreStatusTransitionItem>;

export const StorageUsageBreakdownItem = z.object({
  kind: z.enum(["product_images", "brand_assets", "theme_assets", "other"]),
  bytes: z.number(),
  count: z.number(),
});
export type StorageUsageBreakdownItem = z.infer<typeof StorageUsageBreakdownItem>;

/** One line of the store's SEO health report (docs/SEO-GEO-AEO-PLAN.md Phase 2). `count` is how many items are affected. */
export const SeoHealthCheck = z.object({
  id: z.string(),
  label: z.string(),
  status: z.enum(["ok", "warn", "fail"]),
  detail: z.string(),
  count: z.number().int().nonnegative().optional(),
  /** Admin path where the merchant fixes it. */
  fixHref: z.string().optional(),
});
export type SeoHealthCheck = z.infer<typeof SeoHealthCheck>;

export const SeoHealthView = z.object({
  /** Pages listed in the store's sitemap right now. */
  indexablePageCount: z.number().int().nonnegative(),
  checks: z.array(SeoHealthCheck),
  /** The store's Google product feed. `url` is null while the store is not live or is hidden from search engines. */
  productFeed: z.object({ url: z.string().nullable() }),
  /** Pages kept out of search results, and why (the storefront decides this by rule; see `noindexReason`). Capped; `total` is the full count. */
  noindexed: z
    .object({
      total: z.number().int().nonnegative(),
      items: z.array(z.object({ type: z.enum(["category", "collection", "product", "blog"]), name: z.string(), path: z.string(), reason: z.string() })),
    })
    .optional(),
});
export type SeoHealthView = z.infer<typeof SeoHealthView>;

/** Links in the store's menus and published pages that lead nowhere (docs/STOREFRONT-AUDIT-FIXES-PLAN.md phase 4). */
export const LinkHealthView = z.object({
  scanned: z.number().int().nonnegative(),
  truncated: z.boolean(),
  problems: z.array(
    z.object({
      kind: z.enum(["broken", "platform_host", "shopify_checkout", "www_host"]),
      link: z.string(),
      hint: z.string(),
      /** Broken links: the address a redirect should match, and the page the link most likely meant (both optional). */
      from: z.string().optional(),
      suggestion: z.string().optional(),
      where: z.object({ type: z.enum(["menu", "page", "blog", "product", "collection", "category"]), label: z.string() }),
    }),
  ),
});
export type LinkHealthView = z.infer<typeof LinkHealthView>;

/** An old address the store keeps alive (ADR-051). */
export const RedirectView = z.object({
  id: z.string().uuid(),
  fromPath: z.string(),
  toPath: z.string(),
  statusCode: z.number().int(),
  source: z.enum(["manual", "import", "auto"]),
  createdAt: z.string(),
});
export type RedirectView = z.infer<typeof RedirectView>;

export const RedirectImportRow = z.object({
  from: z.string().min(1).max(600),
  to: z.string().min(1).max(2000),
  status: z.union([z.number().int(), z.string().max(10)]).optional(),
});

export const RedirectImportResult = z.object({
  created: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  results: z.array(z.object({ row: z.number().int(), from: z.string(), ok: z.boolean(), message: z.string().optional() })),
});
export type RedirectImportResult = z.infer<typeof RedirectImportResult>;

export const StorageUsageView = z.object({
  usedBytes: z.number(),
  limitBytes: z.number().nullable(),
  mediaCount: z.number(),
  percentUsed: z.number().nullable(),
  state: z.enum(["ok", "warning", "critical", "over"]),
  providerLabel: z.literal("Platform managed storage"),
  publicMediaConfigured: z.boolean(),
  maxUploadBytes: z.number(),
  maxUploadBytesByKind: z
    .object({
      image: z.number(),
      video: z.number(),
      document: z.number(),
    })
    .optional(),
  breakdown: z.array(StorageUsageBreakdownItem),
});
export type StorageUsageView = z.infer<typeof StorageUsageView>;

export const APPROVED_BRAND_FONTS = [
  "Inter",
  "Plus Jakarta Sans",
  "DM Sans",
  "Poppins",
  "Mukta",
  "Rozha One",
  "Work Sans",
  "Montserrat",
  "Nunito",
  "Space Grotesk",
  "Playfair Display",
  "Lora",
  "Merriweather",
] as const;

export type BrandFont = (typeof APPROVED_BRAND_FONTS)[number];

const AdminHex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Must be a 6-digit hex color code (#rrggbb)");
/** Sidebar and navigation colours of the store admin for one colour mode; null or absent means the default. */
const AdminModeColors = z.object({
  sidebar: AdminHex.nullable().optional(),
  sidebarText: AdminHex.nullable().optional(),
  /** Background and text of a hovered or current navigation row. */
  hover: AdminHex.nullable().optional(),
  hoverText: AdminHex.nullable().optional(),
  /** Background of the page panel and its cards. */
  page: AdminHex.nullable().optional(),
});
export const AdminDashboardColors = z.object({ light: AdminModeColors.optional(), dark: AdminModeColors.optional() });
export type AdminDashboardColors = z.infer<typeof AdminDashboardColors>;

export const BrandSettings = z.object({
  // "default" until the store saves branding for the first time (no row yet), so not a uuid.
  id: z.string(),
  logoLightMediaId: z.string().uuid().nullable().optional(),
  logoDarkMediaId: z.string().uuid().nullable().optional(),
  logoWidth: z.number(),
  faviconMediaId: z.string().uuid().nullable().optional(),
  appleTouchIconMediaId: z.string().uuid().nullable().optional(),
  socialImageMediaId: z.string().uuid().nullable().optional(),
  fontHeading: z.enum(APPROVED_BRAND_FONTS),
  fontBody: z.enum(APPROVED_BRAND_FONTS),
  fontSizeScale: z.string(),
  colorSchemeName: z.string(),
  primaryColor: z.string(),
  secondaryColor: z.string(),
  accentColor: z.string(),
  backgroundColor: z.string(),
  surfaceColor: z.string(),
  textColor: z.string(),
  colorMode: z.enum(["light", "dark", "auto"]),
  cornerRadius: z.enum(["none", "small", "medium", "large", "full"]),
  buttonStyle: z.enum(["solid", "outline", "pill"]),
  /** Colours of the admin dashboard sidebar and navigation, per mode (only the store team sees them). */
  adminColors: AdminDashboardColors.optional(),
  version: z.number(),
  publishedAt: z.string().nullable().optional(),
});
export type BrandSettings = z.infer<typeof BrandSettings>;

export const HexColorCode = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Must be a 6-digit hex color code (#rrggbb)");

export const UpdateBrandSettingsInput = z.object({
  logoLightMediaId: z.string().uuid().nullable().optional(),
  logoDarkMediaId: z.string().uuid().nullable().optional(),
  logoWidth: z.number().int().min(20).max(1000).optional(),
  faviconMediaId: z.string().uuid().nullable().optional(),
  appleTouchIconMediaId: z.string().uuid().nullable().optional(),
  socialImageMediaId: z.string().uuid().nullable().optional(),
  fontHeading: z.enum(APPROVED_BRAND_FONTS).optional(),
  fontBody: z.enum(APPROVED_BRAND_FONTS).optional(),
  fontSizeScale: z.string().optional(),
  colorSchemeName: z.string().optional(),
  primaryColor: HexColorCode.optional(),
  secondaryColor: HexColorCode.optional(),
  accentColor: HexColorCode.optional(),
  backgroundColor: HexColorCode.optional(),
  surfaceColor: HexColorCode.optional(),
  textColor: HexColorCode.optional(),
  colorMode: z.enum(["light", "dark", "auto"]).optional(),
  cornerRadius: z.enum(["none", "small", "medium", "large", "full"]).optional(),
  buttonStyle: z.enum(["solid", "outline", "pill"]).optional(),
  /** Replaces the admin dashboard colours; send null values to go back to the default. */
  adminColors: AdminDashboardColors.optional(),
});
export type UpdateBrandSettingsInput = z.infer<typeof UpdateBrandSettingsInput>;

// --- M2 Theme & Content Schemas ---
export const Theme = z.object({
  // "default-theme" until a theme is activated (no row yet), so not a uuid.
  id: z.string(),
  name: z.string(),
  tokens: z.record(z.string(), z.unknown()),
  settings: z.record(z.string(), z.unknown()),
  isActive: z.boolean(),
  version: z.number(),
});
export type Theme = z.infer<typeof Theme>;

export const PageSeo = z.object({
  title: z.string().max(300).optional(),
  description: z.string().max(1000).optional(),
  imageMediaId: z.string().uuid().nullable().optional(),
});
export type PageSeo = z.infer<typeof PageSeo>;

export const RESERVED_PAGE_SLUGS: ReadonlySet<string> = new Set([
  "account",
  "address",
  "admin",
  "api",
  "blog",
  "cart",
  "categories",
  "checkout",
  "cod",
  "collections",
  "home",
  "media",
  "o",
  "orders",
  "pages",
  "policies",
  "preview",
  "privacy-request",
  "privacy-verify",
  "products",
  "robots.txt",
  "search",
  "signup",
  "sitemap.xml",
  "unsubscribe",
]);

export function isReservedPageSlug(slug: string): boolean {
  const s = slug.toLowerCase().trim();
  if (s.startsWith("template-")) return true;
  return RESERVED_PAGE_SLUGS.has(s);
}

export const PageItem = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  parentId: z.string().uuid().nullable().optional(),
  path: z.string().optional(),
  childCount: z.number().int().optional(),
  seo: PageSeo.nullable().optional(),
  status: z.enum(["draft", "published"]).optional(),
  /** home, home_variant (an unpublished homepage version), landing, custom, or a theme system page (header, footer, product_template, collection_template, cart_template). */
  type: z.string().optional(),
  description: z.string().nullable().optional(),
  publishedVersionId: z.string().uuid().nullable().optional(),
  publishedAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PageItem = z.infer<typeof PageItem>;

export const PageDetail = PageItem.extend({
  blocks: z.array(z.unknown()),
  version: z.number(),
  draftVersionId: z.string().uuid().nullable().optional(),
  hasUnpublishedChanges: z.boolean().optional(),
});
export type PageDetail = z.infer<typeof PageDetail>;

export const ThemeView = z.object({
  name: z.string(),
  version: z.number(),
  blocks: z.array(z.unknown()),
  pages: z.record(z.string(), z.array(z.unknown())),
  tokens: z.record(z.string(), z.unknown()),
  media: z.record(z.string(), z.string()),
});
export type ThemeView = z.infer<typeof ThemeView>;

export const ThemeLibraryItem = z.object({
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  industry: z.string(),
  features: z.array(z.string()),
  previewImageKey: z.string().nullable(),
  version: z.number(),
  isCurrent: z.boolean(),
  installedVersion: z.number().nullable(),
  updateAvailable: z.boolean(),
});
export type ThemeLibraryItem = z.infer<typeof ThemeLibraryItem>;

export const PageVersionItem = z.object({
  id: z.string().uuid(),
  note: z.string().nullable(),
  createdAt: z.string(),
  /** Display name (or email) of the staff member who saved it; null for versions saved before authors were recorded. */
  createdBy: z.string().nullable(),
  blockCount: z.number().int(),
  isPublished: z.boolean(),
  isDraft: z.boolean(),
});
export type PageVersionItem = z.infer<typeof PageVersionItem>;

export const PageVersionDetail = z.object({
  id: z.string().uuid(),
  createdAt: z.string(),
  blocks: z.array(z.unknown()),
});

export const MenuKind = z.enum(["navigation", "filter"]);
export type MenuKind = z.infer<typeof MenuKind>;

export const FilterKind = z.enum([
  "availability",
  "price",
  "brand",
  "category",
  "collection",
  "tag",
  "option",
]);
export type FilterKind = z.infer<typeof FilterKind>;

export const FilterDisplay = z.enum(["checkbox", "range", "swatch"]);
export type FilterDisplay = z.infer<typeof FilterDisplay>;

export const FilterItemConfig = z.object({
  kind: FilterKind,
  label: z.string().min(1),
  display: FilterDisplay,
  optionName: z.string().optional(),
  collapsed: z.boolean().optional(),
});
export type FilterItemConfig = z.infer<typeof FilterItemConfig>;

export const MenuItemType = z.enum([
  "url",
  "page",
  "collection",
  "product",
  "category",
  "brand",
  "blog",
  "blog_category",
  "blog_post",
  "policy",
  "home",
  "search",
  "account",
  "filter",
]);
export type MenuItemType = z.infer<typeof MenuItemType>;

export type MenuItem = {
  id: string;
  title: string;
  url: string;
  type: MenuItemType;
  targetId?: string | undefined;
  openInNewTab?: boolean | undefined;
  filter?: FilterItemConfig | undefined;
  children?: MenuItem[] | undefined;
};

export const MenuItem: z.ZodType<MenuItem> = z.lazy(() =>
  z.object({
    id: z.string(),
    title: z.string().default(""),
    url: z.string().default(""),
    type: MenuItemType.default("url"),
    targetId: z.string().optional(),
    openInNewTab: z.boolean().optional(),
    filter: FilterItemConfig.optional(),
    children: z.array(MenuItem).optional(),
  }),
);

export const Menu = z.object({
  id: z.string().uuid(),
  name: z.string(),
  handle: z.string(),
  kind: MenuKind.default("navigation"),
  itemCount: z.number().int().optional(),
  usedIn: z.array(z.string()).optional(),
  isProtected: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Menu = z.infer<typeof Menu>;

export const MenuDetail = Menu.extend({
  items: z.array(MenuItem),
});
export type MenuDetail = z.infer<typeof MenuDetail>;

// --- M7 Configurable Shipping Schemas (PLAN §5.4) ---
export const ShippingRateItem = z.object({
  id: z.string().uuid(),
  name: z.string(),
  method: z.string(),
  rateType: z.string(),
  pricePaise: z.number().int(),
  thresholdPaise: z.number().int().nullable().optional(),
  minSubtotalPaise: z.number().int().nullable().optional(),
  maxSubtotalPaise: z.number().int().nullable().optional(),
  minWeightGrams: z.number().int().nullable().optional(),
  maxWeightGrams: z.number().int().nullable().optional(),
  minDays: z.number().int().nullable().optional(),
  maxDays: z.number().int().nullable().optional(),
});
export type ShippingRateItem = z.infer<typeof ShippingRateItem>;

export const ShippingZoneItem = z.object({
  id: z.string().uuid(),
  name: z.string(),
  marketId: z.string().uuid().nullable().optional(),
  countries: z.array(z.string()),
  /** Empty = the whole country; otherwise only these states. */
  states: z.array(z.string()).default([]),
  isDefault: z.boolean(),
  rates: z.array(ShippingRateItem),
});
export type ShippingZoneItem = z.infer<typeof ShippingZoneItem>;

export const ShippingSettings = z.object({
  zones: z.array(ShippingZoneItem),
});
export type ShippingSettings = z.infer<typeof ShippingSettings>;

export const UpdateShippingInput = z.object({
  zoneName: z.string().min(1).default("Domestic (India)"),
  standardRatePaise: z.number().int().min(0).default(0),
  expressRatePaise: z.number().int().min(0).default(15000),
  freeShippingThresholdPaise: z.number().int().min(0).nullable().optional(),
  marketId: z.string().uuid().nullable().optional(),
});
export type UpdateShippingInput = z.infer<typeof UpdateShippingInput>;

/** One rate as saved from the shipping settings page. `id` is present for an existing rate and absent for a new one. */
export const SaveShippingRate = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(80),
  method: z.enum(["standard", "express"]),
  rateType: z.enum(["flat", "free_above_threshold", "price_tier", "weight_tier"]),
  pricePaise: z.number().int().min(0).max(100_000_000),
  thresholdPaise: z.number().int().min(0).nullable().optional(),
  minSubtotalPaise: z.number().int().min(0).nullable().optional(),
  maxSubtotalPaise: z.number().int().min(0).nullable().optional(),
  minWeightGrams: z.number().int().min(0).nullable().optional(),
  maxWeightGrams: z.number().int().min(0).nullable().optional(),
  minDays: z.number().int().min(0).max(90).nullable().optional(),
  maxDays: z.number().int().min(0).max(90).nullable().optional(),
});
export type SaveShippingRate = z.infer<typeof SaveShippingRate>;

export const SaveShippingZone = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(80),
  marketId: z.string().uuid().nullable().optional(),
  countries: z.array(z.string().length(2)).min(1).max(250),
  states: z.array(z.string().trim().min(1).max(60)).max(60).default([]),
  isDefault: z.boolean(),
  rates: z.array(SaveShippingRate).max(30),
});
export type SaveShippingZone = z.infer<typeof SaveShippingZone>;

/** Replaces the store's shipping zones and rates in one go (max 20 zones). Zones and rates left out are removed. */
export const SaveShippingZonesInput = z.object({ zones: z.array(SaveShippingZone).min(1).max(20) });
export type SaveShippingZonesInput = z.infer<typeof SaveShippingZonesInput>;

// --- Custom fields (ADR-034) ---
export const CustomFieldType = z.enum(["text", "rich_text", "image", "dropdown", "multi_select", "number", "boolean"]);
export type CustomFieldType = z.infer<typeof CustomFieldType>;
export const CustomFieldResource = z.enum(["product", "collection"]);
export type CustomFieldResource = z.infer<typeof CustomFieldResource>;

export const CustomFieldOption = z.object({ value: z.string(), label: z.string() });

export const CustomFieldDefinition = z.object({
  id: z.string().uuid(),
  resourceType: CustomFieldResource,
  key: z.string(),
  name: z.string(),
  type: CustomFieldType,
  helpText: z.string().nullable(),
  required: z.boolean(),
  showOnStorefront: z.boolean(),
  options: z.array(CustomFieldOption),
  position: z.number().int(),
  archived: z.boolean(),
});
export type CustomFieldDefinition = z.infer<typeof CustomFieldDefinition>;

export const ResourceCustomField = z.object({
  definition: CustomFieldDefinition,
  /** Typed by the field: string, string[], number, boolean, or { mediaId } for images. */
  value: z.unknown().nullable(),
  imageUrl: z.string().optional(),
});
export type ResourceCustomField = z.infer<typeof ResourceCustomField>;

export const ResourceCustomFields = z.object({
  /** False when the store's plan does not include custom fields (Growth and above). */
  enabled: z.boolean(),
  fields: z.array(ResourceCustomField),
});
export type ResourceCustomFields = z.infer<typeof ResourceCustomFields>;

// --- Bulk editor (docs/BULK-EDITOR-PLAN.md) ---
export const BulkResult = z.object({ id: z.string().uuid(), ok: z.boolean(), error: z.string().optional() });
export const BulkResults = z.object({ results: z.array(BulkResult) });
const BulkSeo = z.object({ title: z.string().max(200).nullable().optional(), description: z.string().max(500).nullable().optional() });
export const BulkVariantPatch = z.object({
  id: z.string().uuid(),
  sku: z.string().min(1).max(64).optional(),
  barcode: z.string().max(64).nullable().optional(),
  price: z.number().int().min(0).optional(),
  compareAtPrice: z.number().int().min(0).nullable().optional(),
  costPrice: z.number().int().min(0).nullable().optional(),
  trackInventory: z.boolean().optional(),
  allowBackorder: z.boolean().optional(),
  preorderEnabled: z.boolean().optional(),
  preorderShipsOn: z.string().nullable().optional(),
  preorderMessage: z.string().max(200).nullable().optional(),
  weightGrams: z.number().int().min(0).max(1_000_000).nullable().optional(),
  dimensions: z.object({ lengthCm: z.number().min(0).max(1000).optional(), widthCm: z.number().min(0).max(1000).optional(), heightCm: z.number().min(0).max(1000).optional() }).nullable().optional(),
  /** Wanted on-hand quantity at the default location (saved as a correction movement). */
  stockOnHand: z.number().int().min(0).max(10_000_000).optional(),
});
export const BulkProductPatch = z.object({
  title: z.string().min(1).max(250).optional(),
  slug: z.string().max(250).optional(),
  status: z.enum(["draft", "active", "unlisted", "archived"]).optional(),
  descriptionJson: z.unknown().optional(),
  shortDescription: z.string().max(1000).optional(),
  brandId: z.string().uuid().nullable().optional(),
  productType: z.string().max(100).optional(),
  tags: z.array(z.string().max(60)).max(100).optional(),
  requiresShipping: z.boolean().optional(),
  kind: z.enum(["physical", "digital"]).optional(),
  isFeatured: z.boolean().optional(),
  priceOnRequest: z.boolean().optional(),
  returnable: z.boolean().optional(),
  taxClassId: z.string().uuid().nullable().optional(),
  hsn: z.string().max(20).nullable().optional(),
  seo: BulkSeo.nullable().optional(),
  primaryCategoryId: z.string().uuid().nullable().optional(),
  extraCategoryIds: z.array(z.string().uuid()).optional(),
  collectionIds: z.array(z.string().uuid()).optional(),
});
export const BulkProductItem = z.object({
  id: z.string().uuid(),
  product: BulkProductPatch.optional(),
  variants: z.array(BulkVariantPatch).max(250).optional(),
  customFields: z.record(z.string().uuid(), z.unknown()).optional(),
});
export const BulkCategoryItem = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(250).optional(),
  slug: z.string().max(250).optional(),
  description: z.string().max(500).nullable().optional(),
  descriptionJson: z.lazy(() => RichDescription).nullable().optional(),
  parentId: z.string().uuid().nullable().optional(),
  imageMediaId: z.string().uuid().nullable().optional(),
  position: z.number().int().optional(),
  isActive: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  sortOrder: z.string().optional(),
  seo: BulkSeo.nullable().optional(),
});
export const BulkCollectionItem = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(250).optional(),
  slug: z.string().max(250).optional(),
  description: z.string().max(300).nullable().optional(),
  descriptionJson: z.lazy(() => RichDescription).nullable().optional(),
  imageMediaId: z.string().uuid().nullable().optional(),
  sortOrder: z.enum(["manual", "best_selling", "title_asc", "title_desc", "price_asc", "price_desc", "created_desc", "created_asc"]).optional(),
  published: z.boolean().optional(),
  indexable: z.boolean().optional(),
  seo: BulkSeo.nullable().optional(),
});

// --- Admin oRPC Contract ---
export const PaymentsStatus = z.object({
  razorpay: z.object({
    configured: z.boolean(),
    keyIdHint: z.string().nullable(),
    hasWebhookSecret: z.boolean(),
  }),
  cod: z.object({ enabled: z.boolean(), feePaise: z.number().int() }),
  encryptionKeyConfigured: z.boolean(),
});
export type PaymentsStatus = z.infer<typeof PaymentsStatus>;

/** A payment provider as one store sees it (ADMIN-IMPROVEMENTS-PLAN §6.4). Never carries a key or secret. */
export const StorePaymentProvider = z.object({
  provider: z.enum(["razorpay", "stripe", "cashfree", "paypal"]),
  displayName: z.string(),
  platformEnabled: z.boolean(),
  liveModeAllowed: z.boolean(),
  state: z.enum(["not_connected", "connected_test", "active", "live_blocked"]),
  mode: z.enum(["test", "live"]).nullable(),
  keyHint: z.string().nullable(),
  hasWebhookSecret: z.boolean(),
  lastTestAt: z.string().nullable(),
  lastTestOk: z.boolean().nullable(),
  lastTestError: z.string().nullable(),
  webhookPath: z.string(),
  tenantId: z.string().uuid(),
  checkoutLive: z.boolean(),
});
export type StorePaymentProvider = z.infer<typeof StorePaymentProvider>;

export const AdminMeStore = z.object({
  tenantId: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.string(),
  country: z.string().default("IN"),
  role: z.string(),
  permissions: z.array(z.string()),
  /** A store created with the free trial off that has not paid yet: the admin shows "Activate your store" until it does. */
  paymentRequired: z.boolean().default(false),
});
export const AdminMeSupport = z.object({
  sessionId: z.string().uuid(),
  scope: z.enum(["read_only", "write"]),
  consent: z.enum(["owner_approved", "standing_consent", "emergency"]),
  reason: z.string(),
  ticketRef: z.string(),
  expiresAt: z.string(),
});
export const AdminMe = z.object({
  user: z.object({ id: z.string().uuid(), email: z.string(), name: z.string() }),
  stores: z.array(AdminMeStore),
  /** Present only when the caller is a platform support session (X-Support-Token), never for a normal sign-in. */
  support: AdminMeSupport.optional(),
});
export type AdminMe = z.infer<typeof AdminMe>;

// ---- Account and Profile (docs/ACCOUNTS-PROFILE-PLAN.md phase 1) ----
export const AccountProfile = z.object({
  id: z.string().uuid(),
  email: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  jobTitle: z.string().nullable(),
  image: z.string().nullable(),
  locale: z.string(),
  timezone: z.string().nullable(),
  dateFormat: z.string().nullable(),
  timeFormat: z.string().nullable(),
  defaultLanding: z.string().nullable(),
  uiDensity: z.string().nullable(),
  twoFactorEnabled: z.boolean(),
  /** True when the person signs in with a password (so changing the email asks for it); false for Google-only sign-in. */
  hasPassword: z.boolean(),
  createdAt: z.string(),
  access: z.array(
    z.object({
      tenantId: z.string().uuid(),
      storeName: z.string(),
      role: z.string(),
      permissions: z.array(z.string()),
      joinedAt: z.string().nullable(),
      invitedBy: z.string().nullable(),
      /** The store owner to ask for more access; null for the owner themselves or when none is found. */
      owner: z.object({ name: z.string(), email: z.string() }).nullable(),
    }),
  ),
});
export type AccountProfile = z.infer<typeof AccountProfile>;
export const AccountProfileInput = z.object({
  name: z.string().min(1).max(120).optional(),
  phone: z.string().max(20).nullable().optional(),
  jobTitle: z.string().max(80).nullable().optional(),
  image: z.string().max(2000).nullable().optional(),
  timezone: z.string().max(64).nullable().optional(),
  dateFormat: z.enum(["dd/mm/yyyy", "mm/dd/yyyy", "yyyy-mm-dd"]).nullable().optional(),
  timeFormat: z.enum(["12h", "24h"]).nullable().optional(),
  defaultLanding: z.enum(["dashboard", "orders", "products", "analytics"]).nullable().optional(),
  uiDensity: z.enum(["comfortable", "compact"]).nullable().optional(),
});
export type AccountProfileInput = z.infer<typeof AccountProfileInput>;
export const AccountSession = z.object({
  id: z.string(),
  device: z.string(),
  ip: z.string().nullable(),
  signedInAt: z.string(),
  lastActiveAt: z.string(),
  current: z.boolean(),
});
export const AccountSecurityEvent = z.object({ id: z.string(), type: z.string(), ip: z.string().nullable(), device: z.string(), at: z.string() });
export const AccountAlert = z.object({
  key: z.string(),
  label: z.string(),
  description: z.string(),
  category: z.string(),
  locked: z.boolean(),
  muted: z.boolean(),
});

export const StoreSupportSession = z.object({
  id: z.string().uuid(),
  staffName: z.string(),
  staffEmail: z.string(),
  reason: z.string(),
  ticketRef: z.string(),
  consent: z.enum(["owner_approved", "standing_consent", "emergency"]),
  scope: z.enum(["read_only", "write"]),
  status: z.enum(["pending_owner_approval", "active", "denied", "ended", "expired"]),
  requestedAt: z.string(),
  expiresAt: z.string(),
  actionsCount: z.number(),
});

// --- Review Schemas (Phase E) ---
export const Review = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  productTitle: z.string().optional(),
  productSlug: z.string().optional(),
  variantId: z.string().uuid().nullable().optional(),
  variantTitle: z.string().nullable().optional(),
  customerId: z.string().uuid().nullable().optional(),
  orderItemId: z.string().uuid().nullable().optional(),
  reviewerName: z.string(),
  rating: z.number().int().min(1).max(5),
  title: z.string().nullable().optional(),
  body: z.string(),
  status: z.enum(["published", "on_hold", "spam", "archived"]),
  /** How the review got here: a shopper wrote it, or the store added or imported it. */
  source: z.enum(["customer", "manual", "import"]).optional(),
  replyText: z.string().nullable().optional(),
  repliedAt: z.string().nullable().optional(),
  isVerifiedPurchase: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Review = z.infer<typeof Review>;

export const ReviewStats = z.object({
  total: z.number().int(),
  published: z.number().int(),
  onHold: z.number().int(),
  spam: z.number().int().optional(),
  archived: z.number().int().optional(),
  replied: z.number().int(),
  awaitingReply: z.number().int(),
  averageRating: z.number(),
  ratingCounts: z.object({
    5: z.number().int(),
    4: z.number().int(),
    3: z.number().int(),
    2: z.number().int(),
    1: z.number().int(),
  }),
});
export type ReviewStats = z.infer<typeof ReviewStats>;

// --- Quotes Schemas ---
export const QuoteRequest = z.object({
  id: z.string().uuid(),
  number: z.string(),
  productId: z.string().uuid(),
  variantId: z.string().uuid(),
  productTitle: z.string(),
  variantTitle: z.string(),
  quantity: z.number().int().min(1),
  name: z.string(),
  email: z.string(),
  phone: z.string(),
  company: z.string().nullable().optional(),
  message: z.string().nullable().optional(),
  status: z.enum(["new", "quoted", "accepted", "lost", "expired"]),
  derivedStage: z.enum(["needs_reply", "quote_sent", "accepted", "expired", "closed"]),
  adminNote: z.string().nullable().optional(),
  quotedTotal: z.number().nullable().optional(),
  quoteNote: z.string().nullable().optional(),
  validUntil: z.string().nullable().optional(),
  quotedAt: z.string().nullable().optional(),
  orderId: z.string().uuid().nullable().optional(),
  orderNumber: z.string().nullable().optional(),
  orderStatus: z.string().nullable().optional(),
  orderPaymentStatus: z.string().nullable().optional(),
  orderConfirmUrl: z.string().nullable().optional(),
  orderViewUrl: z.string().nullable().optional(),
  customerId: z.string().uuid().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type QuoteRequest = z.infer<typeof QuoteRequest>;

export const QuoteStats = z.object({
  needsReply: z.number().int().min(0),
  quoteSent: z.number().int().min(0),
  expired: z.number().int().min(0),
  accepted: z.number().int().min(0),
  totalQuotesValue: z.number().int().min(0),
});
export type QuoteStats = z.infer<typeof QuoteStats>;

export const AbandonedCheckoutItem = z.object({
  id: z.string().uuid(),
  cartToken: z.string(),
  customer: z.object({
    name: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
    phone: z.string().nullable().optional(),
  }),
  itemsSummary: z.object({
    firstTitle: z.string().nullable().optional(),
    count: z.number().int(),
    productId: z.string().uuid().nullable().optional(),
    productSlug: z.string().nullable().optional(),
  }),
  total: z.number().int(), // minor units / paise
  currency: z.string().default("INR"),
  abandonedAt: z.string(),
  recovered: z.boolean(),
  recoveredAt: z.string().nullable().optional(),
  /** The order a recovered cart became. */
  order: z.object({ id: z.string().uuid(), number: z.string() }).nullable().optional(),
  emailStatus: z.enum(["not_sent", "sent", "failed", "not_applicable"]),
  recoverySentAt: z.string().nullable().optional(),
  remindersSent: z.number().int().min(0),
});
export type AbandonedCheckoutItem = z.infer<typeof AbandonedCheckoutItem>;

export const AbandonedCheckoutStats = z.object({
  abandoned: z.number().int().min(0),
  open: z.number().int().min(0),
  recovered: z.number().int().min(0),
  emailsSent: z.number().int().min(0),
  potentialRevenue: z.number().int().min(0), // paise
  recoveredOrders: z.number().int().min(0),
  recoveredValue: z.number().int().min(0),
});
export type AbandonedCheckoutStats = z.infer<typeof AbandonedCheckoutStats>;

export const ReturnReasonConfig = z.object({
  id: z.string(),
  label: z.string(),
  photoRequirement: z.enum(["required", "optional", "not_asked"]),
});
export type ReturnReasonConfig = z.infer<typeof ReturnReasonConfig>;

export const ReturnSettings = z.object({
  acceptReturns: z.boolean(),
  allowExchanges: z.boolean(),
  returnWindowDays: z.number().int().min(1).max(90),
  reasons: z.array(ReturnReasonConfig),
  instructions: z.string(),
  policyText: z.string(),
});
export type ReturnSettings = z.infer<typeof ReturnSettings>;

export const AdminReturnStats = z.object({
  needsReview: z.number().int().min(0),
  awaitingItem: z.number().int().min(0),
  toResolve: z.number().int().min(0),
  resolvedLast30Days: z.number().int().min(0),
});
export type AdminReturnStats = z.infer<typeof AdminReturnStats>;

export const AdminReturnItem = z.object({
  title: z.string(),
  variantTitle: z.string().nullable().optional(),
  quantity: z.number().int(),
  unitPrice: z.number().int(),
  lineTotal: z.number().int(),
});
export type AdminReturnItem = z.infer<typeof AdminReturnItem>;

export const AdminReturnListItem = z.object({
  id: z.string().uuid(),
  number: z.string(),
  status: z.string(),
  reason: z.string(),
  resolution: z.string(),
  requestedResolution: z.string().nullable().optional(),
  customerComment: z.string().nullable().optional(),
  exchangeRequest: z.string().nullable().optional(),
  decisionMessage: z.string().nullable().optional(),
  adminNote: z.string().nullable().optional(),
  refundMethod: z.string().nullable().optional(),
  refundReference: z.string().nullable().optional(),
  refundAmount: z.number().nullable().optional(),
  refundedAt: z.string().nullable().optional(),
  refundState: z.enum(["in_progress", "not_sent"]).nullable().optional(),
  exchangeNote: z.string().nullable().optional(),
  exchangeOrderId: z.string().uuid().nullable().optional(),
  photosCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  orderId: z.string().uuid(),
  orderNumber: z.string(),
  orderStatus: z.string(),
  customerEmail: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
  items: z.array(AdminReturnItem),
  computedRefundAmount: z.number().int(),
});
export type AdminReturnListItem = z.infer<typeof AdminReturnListItem>;

export const AdminReturnDetail = z.object({
  id: z.string().uuid(),
  number: z.string(),
  status: z.string(),
  reason: z.string(),
  resolution: z.string(),
  requestedResolution: z.string().nullable().optional(),
  customerComment: z.string().nullable().optional(),
  exchangeRequest: z.string().nullable().optional(),
  decisionMessage: z.string().nullable().optional(),
  adminNote: z.string().nullable().optional(),
  refundMethod: z.string().nullable().optional(),
  refundReference: z.string().nullable().optional(),
  refundAmount: z.number().nullable().optional(),
  refundedAt: z.string().nullable().optional(),
  refundState: z.enum(["in_progress", "not_sent"]).nullable().optional(),
  exchangeNote: z.string().nullable().optional(),
  exchangeOrderId: z.string().uuid().nullable().optional(),
  photos: z.array(z.object({ id: z.string(), url: z.string(), filename: z.string() })),
  createdAt: z.string(),
  updatedAt: z.string(),
  order: z.object({
    id: z.string().uuid(),
    number: z.string(),
    status: z.string(),
    paymentStatus: z.string(),
    grandTotal: z.number(),
    totalAlreadyRefunded: z.number(),
    maxRefundable: z.number(),
    paymentMethod: z.string(),
    customerEmail: z.string().nullable().optional(),
    customerName: z.string().nullable().optional(),
    customerPhone: z.string().nullable().optional(),
    shippingAddress: z.record(z.string(), z.unknown()).nullable().optional(),
    createdAt: z.string(),
  }),
  items: z.array(
    z.object({
      id: z.string().uuid(),
      orderItemId: z.string().uuid(),
      title: z.string(),
      variantTitle: z.string().nullable().optional(),
      quantity: z.number().int(),
      bought: z.number().int(),
      unitPrice: z.number().int(),
      lineTotal: z.number().int(),
      restock: z.boolean(),
    }),
  ),
  computedRefundAmount: z.number().int(),
  timeline: z.array(
    z.object({
      id: z.string().uuid(),
      type: z.string(),
      message: z.string(),
      actorType: z.string(),
      actorId: z.string().nullable().optional(),
      createdAt: z.string(),
      data: z.record(z.string(), z.unknown()).nullable().optional(),
    }),
  ),
});
export type AdminReturnDetail = z.infer<typeof AdminReturnDetail>;

// --- M8 Custom Domains Schemas (PLAN §8, ADR-007, ADR-017) ---
export const CustomDomainItem = z.object({
  id: z.string().uuid(),
  hostname: z.string(),
  type: z.string(),
  isPrimary: z.boolean(),
  status: z.string(),
  sslStatus: z.string().nullable().optional(),
  prevalidateTxt: z.boolean().nullable().optional(),
  verification: z
    .object({
      cname: z.string().optional(),
      txt: z
        .object({
          name: z.string(),
          value: z.string(),
        })
        .optional(),
      dcv: z
        .object({
          name: z.string(),
          value: z.string(),
        })
        .optional(),
      ownershipVerified: z.boolean().optional(),
    })
    .nullable()
    .optional(),
  routing: z.lazy(() => CustomDomainRouting).optional(),
  createdAt: z.string(),
});
export type CustomDomainItem = z.infer<typeof CustomDomainItem>;

/**
 * What the platform saw when it last looked at a custom domain's own DNS and made a real request to it, plus the
 * records the merchant should create (read live from the platform's fallback origin, never hardcoded).
 */
export const CustomDomainRouting = z.object({
  status: z.enum(["unknown", "dns_missing", "dns_wrong", "dns_ok", "reachable"]),
  seen: z.object({ a: z.array(z.string()), aaaa: z.array(z.string()), cname: z.string().nullable() }),
  probeFailed: z.boolean(),
  failures: z.number().int(),
  checkedAt: z.string().nullable(),
  expected: z.object({ cname: z.string(), a: z.array(z.string()), aaaa: z.array(z.string()) }),
});
export type CustomDomainRouting = z.infer<typeof CustomDomainRouting>;

export const CustomDomainVerifyResult = z.object({
  id: z.string().uuid(),
  hostname: z.string(),
  status: z.string(),
  sslStatus: z.string().nullable().optional(),
  routing: CustomDomainRouting.optional(),
});
export type CustomDomainVerifyResult = z.infer<typeof CustomDomainVerifyResult>;

// --- Settings Phase 5 Payment Methods Schemas (Slice 5A, SETTINGS-SCHEMA §6.1) ---
export const PaymentMethodItem = z.object({
  id: z.string().uuid(),
  provider: z.enum(["cod", "razorpay", "stripe", "cashfree", "paypal"]),
  displayName: z.string(),
  status: z.enum(["disabled", "pending_setup", "active", "unavailable", "error"]),
  mode: z.enum(["live", "test"]).nullable().optional(),
  sortOrder: z.number().int(),
  publicConfig: z.record(z.string(), z.unknown()),
  setupState: z.record(z.string(), z.unknown()),
  version: z.number().int(),
  enabledAt: z.string().nullable().optional(),
  disabledAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PaymentMethodItem = z.infer<typeof PaymentMethodItem>;

export const UpdateCodInput = z.object({
  enabled: z.boolean(),
  displayName: z.string().min(1).max(80).optional(),
  feePaise: z.number().int().min(0).max(50000),
  minOrderPaise: z.number().int().min(0).nullable().optional(),
  maxOrderPaise: z.number().int().min(0).nullable().optional(),
});
export type UpdateCodInput = z.infer<typeof UpdateCodInput>;

// --- Settings Phase 5 Plan & Billing Schemas (Slice 5C & 5D, SETTINGS-SCHEMA §4.1) ---
export const PlanAndBillingUsageItem = z.object({
  key: z.enum(["products", "staff_seats", "storage_mb", "orders_month", "emails_month", "custom_domains"]),
  description: z.string(),
  used: z.number(),
  limit: z.number().nullable(),
  unit: z.string(),
  enforcement: z.enum(["hard", "soft", "notify"]),
  percentUsed: z.number(),
});
export type PlanAndBillingUsageItem = z.infer<typeof PlanAndBillingUsageItem>;

export const PlanAndBillingInvoiceItem = z.object({
  id: z.string().uuid(),
  number: z.string(),
  issuedAt: z.string(),
  paidAt: z.string().nullable().optional(),
  amountPaise: z.number().int(),
  taxPaise: z.number().int(),
  /** Currency of the amounts (minor units): INR, or USD for stores outside India. Absent on old responses means INR. */
  currency: z.string().optional(),
  status: z.enum(["issued", "paid", "void", "trial"]),
  downloadable: z.boolean(),
  refunds: z.array(z.object({ id: z.string().uuid(), amountPaise: z.number().int(), status: z.enum(["pending", "processed"]), creditNoteNumber: z.string().nullable() })),
});
export type PlanAndBillingInvoiceItem = z.infer<typeof PlanAndBillingInvoiceItem>;

export const PlanAndBillingView = z.object({
  plan: z
    .object({
      code: z.string(),
      name: z.string(),
      interval: z.enum(["monthly", "yearly"]),
      status: z.enum(["trialing", "active", "past_due", "suspended", "cancelled"]),
      currentPeriodEnd: z.string().nullable().optional(),
      features: z.record(z.string(), z.unknown()),
      limits: z.record(z.string(), z.unknown()),
      daysLeftInTrial: z.number().int().optional(),
    })
    .nullable(),
  usage: z.array(PlanAndBillingUsageItem),
  invoices: z.array(PlanAndBillingInvoiceItem),
  billing: z.object({
    available: z.boolean(),
    testMode: z.boolean(),
    provider: z.enum(["razorpay", "cashfree", "paypal"]),
    currency: z.string().optional(),
    hasSubscription: z.boolean(),
    authorized: z.boolean(),
    intro: z.object({ pricePaise: z.number().int(), endsAt: z.string(), nextPlanName: z.string(), nextPlanPricePaise: z.number().int() }).nullable(),
    lapse: z.object({ pauseAt: z.string(), paused: z.boolean() }).nullable(),
    activationRequired: z.boolean(),
    phoneOnFile: z.boolean(),
    firstChargeAt: z.string().nullable(),
    freePeriodEndsAt: z.string().nullable(),
    promotion: z
      .object({
        code: z.string().nullable(),
        kind: z.enum(["percent_off", "free_months", "lifetime_free"]),
        percentOff: z.number().int().nullable(),
        durationMonths: z.number().int(),
        endsAt: z.string().nullable(),
      })
      .nullable(),
    firstPaymentCoupon: z.object({ percentOff: z.number().int(), planCode: z.string().nullable() }).nullable(),
    cancelAt: z.string().nullable(),
  }),
  openPlanChangeRequest: z
    .object({
      id: z.string().uuid(),
      requestedBy: z.string().uuid(),
      fromPlanId: z.string().uuid().nullable().optional(),
      toPlanId: z.string().uuid(),
      toPlanCode: z.string(),
      toPlanName: z.string(),
      interval: z.enum(["monthly", "yearly"]),
      note: z.string().nullable().optional(),
      status: z.enum(["open", "approved", "declined", "cancelled"]),
      createdAt: z.string(),
    })
    .nullable(),
});
export type PlanAndBillingView = z.infer<typeof PlanAndBillingView>;

export const AvailablePlanSummary = z.object({
  cycleDays: z.number().int().nullable().optional(),
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  priceMonthlyPaise: z.number().int(),
  priceYearlyPaise: z.number().int(),
  priceMonthlyUsdCents: z.number().int().nullable().optional(),
  priceYearlyUsdCents: z.number().int().nullable().optional(),
  isCurrent: z.boolean(),
  tagline: z.string().nullable().optional(),
  badge: z.string().nullable().optional(),
  /** Card lines saved in Super Admin, with every limit already filled in. */
  bullets: z.array(z.string()).optional(),
});
export type AvailablePlanSummary = z.infer<typeof AvailablePlanSummary>;

export const RequestPlanChangeInput = z.object({
  toPlanId: z.string().uuid(),
  interval: z.enum(["monthly", "yearly"]),
  note: z.string().max(500).optional(),
});
export type RequestPlanChangeInput = z.infer<typeof RequestPlanChangeInput>;

// --- Settings Phase 6 Tax & Shipping Schemas (Slice 6A, 6B, 6C) ---
/** Any rate from 0 to 100%, in basis points (2 decimals). */
const TaxRateBps = z.number().int().min(0).max(10_000);

export const TaxClassItem = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(60),
  rateBps: TaxRateBps,
  defaultHsn: z
    .string()
    .regex(/^[0-9]{4}([0-9]{2}([0-9]{2})?)?$/, "HSN must be 4, 6, or 8 digits")
    .nullable()
    .optional(),
  isDefault: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TaxClassItem = z.infer<typeof TaxClassItem>;

export const CreateTaxClassInput = z.object({
  name: z.string().min(1).max(60),
  rateBps: TaxRateBps,
  defaultHsn: z
    .string()
    .regex(/^[0-9]{4}([0-9]{2}([0-9]{2})?)?$/, "HSN must be 4, 6, or 8 digits")
    .nullable()
    .optional(),
  isDefault: z.boolean().optional(),
  /** Set when the class comes from the suggested list the merchant reviewed and accepted (ADR-056). */
  suggestedAsOf: z.string().max(40).optional(),
});
export type CreateTaxClassInput = z.infer<typeof CreateTaxClassInput>;

export const UpdateTaxClassInput = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(60).optional(),
  rateBps: TaxRateBps.optional(),
  defaultHsn: z
    .string()
    .regex(/^[0-9]{4}([0-9]{2}([0-9]{2})?)?$/, "HSN must be 4, 6, or 8 digits")
    .nullable()
    .optional(),
  isDefault: z.boolean().optional(),
});
export type UpdateTaxClassInput = z.infer<typeof UpdateTaxClassInput>;

export const GstStatus = z.enum(["registered", "unregistered", "composition"]);
export type GstStatus = z.infer<typeof GstStatus>;
export const TaxSettings = z.object({
  /** An Indian store's answer (ADR-057); null = not answered. */
  gstStatus: GstStatus.nullable(),
  taxCollection: z.boolean(),
  gstin: z.string().nullable(),
  sellerState: z.string().nullable(),
  pricesIncludeTax: z.boolean(),
  shippingTax: z.enum(["highest_line_rate", "none"]),
  defaultTaxClassId: z.string().uuid().nullable().optional(),
  /** Media library image printed above "Authorised signatory" on tax invoices. */
  signatureMediaId: z.string().uuid().nullable(),
  classes: z.array(TaxClassItem),
  version: z.number().int(),
});
export type TaxSettings = z.infer<typeof TaxSettings>;

export const UpdateTaxSettingsInput = z.object({
  gstStatus: GstStatus.optional(),
  taxCollection: z.boolean().optional(),
  gstin: z.string().nullable().optional(),
  sellerState: z.string().nullable().optional(),
  pricesIncludeTax: z.boolean().optional(),
  shippingTax: z.enum(["highest_line_rate", "none"]).optional(),
  defaultTaxClassId: z.string().uuid().nullable().optional(),
  signatureMediaId: z.string().uuid().nullable().optional(),
  expectedVersion: z.number().int().optional(),
});
export type UpdateTaxSettingsInput = z.infer<typeof UpdateTaxSettingsInput>;

export const ShippingPreviewInput = z.object({
  subtotalPaise: z.number().int().min(0),
  /** Total cart weight in grams, for weight-based rates. */
  weightGrams: z.number().int().min(0).max(100_000_000).optional(),
  destinationCountry: z.string().length(2).optional(),
  destinationState: z.string().optional(),
  destinationPincode: z.string().optional(),
  marketId: z.string().uuid().nullable().optional(),
});
export type ShippingPreviewInput = z.infer<typeof ShippingPreviewInput>;

export const ShippingPreviewRateResult = z.object({
  method: z.string(),
  title: z.string(),
  amountPaise: z.number().int(),
  isFree: z.boolean(),
  estimatedDays: z.string(),
  applicable: z.boolean(),
  trace: z.string(),
});
export type ShippingPreviewRateResult = z.infer<typeof ShippingPreviewRateResult>;

export const ShippingPreviewResult = z.object({
  zoneName: z.string(),
  rates: z.array(ShippingPreviewRateResult),
});
export type ShippingPreviewResult = z.infer<typeof ShippingPreviewResult>;

// --- Notification Settings (Slice 7A) ---
export const NotificationSender = z.object({
  displayName: z.string().min(1).max(60).optional(),
  replyToEmail: z.string().email().optional(),
});

export const NotificationCustomerEvents = z.object({
  orderConfirmation: z.boolean(),
  shipment: z.boolean(),
  delivery: z.boolean(),
  cancellation: z.boolean(),
  refund: z.boolean(),
  returnUpdates: z.boolean(),
  preorderReminders: z.boolean(),
  accountSecurity: z.literal(true),
});

export const NotificationStaffEvents = z.object({
  newOrder: z.object({
    enabled: z.boolean(),
    recipients: z.array(z.string().email()).max(5),
  }),
});

export const NotificationPreferences = z.object({
  v: z.literal(1),
  sender: NotificationSender,
  customer: NotificationCustomerEvents,
  staff: NotificationStaffEvents,
  footerNote: z.string().max(300).optional(),
  channels: z.object({ email: z.literal(true) }),
});

export const EmailLogEntry = z.object({
  id: z.string().uuid(),
  template: z.string(),
  toEmailMasked: z.string(),
  subject: z.string(),
  status: z.string(),
  channel: z.string(),
  eventKey: z.string().nullable(),
  suppressedReason: z.string().nullable(),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
});

export const NotificationSettings = z.object({
  preferences: NotificationPreferences,
  platformMailerConfigured: z.boolean(),
  recentDeliveries: z.array(EmailLogEntry),
});

export const UpdateNotificationSettingsInput = z.object({
  sender: z
    .object({
      displayName: z.string().min(1).max(60).optional(),
      replyToEmail: z.string().email().optional(),
    })
    .optional(),
  customer: z
    .object({
      orderConfirmation: z.boolean().optional(),
      shipment: z.boolean().optional(),
      delivery: z.boolean().optional(),
      cancellation: z.boolean().optional(),
      refund: z.boolean().optional(),
      returnUpdates: z.boolean().optional(),
      preorderReminders: z.boolean().optional(),
    })
    .optional(),
  staff: z
    .object({
      newOrder: z
        .object({
          enabled: z.boolean().optional(),
          recipients: z.array(z.string().email()).max(5).optional(),
        })
        .optional(),
    })
    .optional(),
  footerNote: z.string().max(300).optional(),
});

// --- Store Policies (Slice 7B) ---
export const PolicyMark = z.object({
  type: z.enum(["bold", "italic", "link"]),
  start: z.number().int().min(0),
  end: z.number().int().min(0),
  href: z.string().optional(),
});

export const PolicyBlock = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("heading"),
    level: z.union([z.literal(2), z.literal(3)]),
    text: z.string().min(1).max(300),
  }),
  z.object({
    type: z.literal("paragraph"),
    text: z.string().min(1).max(2000),
    marks: z.array(PolicyMark).optional(),
  }),
  z.object({
    type: z.literal("list"),
    style: z.enum(["ordered", "unordered"]).default("unordered"),
    items: z.array(z.string().min(1).max(500)).min(1).max(50),
  }),
  z.object({
    type: z.literal("divider"),
  }),
]);

/** Long description of a category or collection: policy-style blocks, and empty is allowed. */
export const RichDescription = z.object({
  v: z.literal(1),
  blocks: z.array(PolicyBlock).max(80),
});
export type RichDescription = z.infer<typeof RichDescription>;

export const PolicyContent = z.object({
  v: z.literal(1),
  blocks: z.array(PolicyBlock).min(1).max(80),
});

export const PolicySummaryItem = z.object({
  id: z.string().uuid(),
  handle: z.enum(["refund", "privacy", "terms", "shipping", "legal_notice"]),
  title: z.string(),
  hasDraft: z.boolean(),
  publishedVersion: z.number().int().nullable(),
  publishedAt: z.string().nullable(),
  draftUpdatedAt: z.string(),
});

export const PolicyDetail = z.object({
  id: z.string().uuid(),
  handle: z.enum(["refund", "privacy", "terms", "shipping", "legal_notice"]),
  title: z.string(),
  draftContent: PolicyContent,
  publishedVersion: z
    .object({
      id: z.string().uuid(),
      version: z.number().int(),
      title: z.string(),
      content: PolicyContent,
      contentSha256: z.string(),
      publishedAt: z.string(),
    })
    .nullable(),
  draftUpdatedAt: z.string(),
});

export const SavePolicyDraftInput = z.object({
  handle: z.enum(["refund", "privacy", "terms", "shipping", "legal_notice"]),
  title: z.string().min(1).max(120).optional(),
  content: PolicyContent,
});

export const PolicyVersionItem = z.object({
  id: z.string().uuid(),
  version: z.number().int(),
  title: z.string(),
  content: PolicyContent,
  contentSha256: z.string(),
  publishedBy: z.string().uuid().nullable(),
  publishedAt: z.string(),
});

// --- Customer Privacy (Slice 7C) ---
export const PrivacySettings = z.object({
  privacyContactEmail: z.string().email().nullable(),
  grievanceOfficerName: z.string().nullable(),
  requestSlaDays: z.number().int().min(7).max(90),
  /** Cookie banner and optional tracking integrations (ADR-047). */
  consent: ConsentSettings,
  /** Server-side conversion credentials: only whether they are set, never the values. */
  conversionCredentials: z.object({ metaAccessTokenSet: z.boolean(), ga4ApiSecretSet: z.boolean() }),
  /** Server-side purchase events of the last 7 days, by outcome. */
  conversionStats: z.object({
    sent: z.number().int(),
    failed: z.number().int(),
    pending: z.number().int(),
    skipped: z.number().int(),
    byProvider: z.object({
      meta: z.object({ sent: z.number().int(), failed: z.number().int(), pending: z.number().int() }),
      ga4: z.object({ sent: z.number().int(), failed: z.number().int(), pending: z.number().int() }),
    }),
  }),
  /** Counts of products included/excluded from `/feeds/google.xml`. */
  feedSummary: z
    .object({
      included: z.number().int(),
      excludedNoImage: z.number().int(),
      excludedNoPrice: z.number().int(),
      excludedDigital: z.number().int(),
      excludedQuoteOnly: z.number().int(),
    })
    .optional(),
  version: z.number().int(),
});

export const UpdatePrivacySettingsInput = z.object({
  privacyContactEmail: z.string().email().nullable().optional(),
  grievanceOfficerName: z.string().max(120).nullable().optional(),
  requestSlaDays: z.number().int().min(7).max(90).optional(),
  consent: ConsentSettings.optional(),
  expectedVersion: z.number().int().optional(),
});

export const PrivacyRequestItem = z.object({
  id: z.string().uuid(),
  requesterEmail: z.string().email(),
  kind: z.enum(["access", "correction", "erasure", "grievance", "withdraw_consent"]),
  details: z.string().nullable(),
  status: z.enum(["pending_verification", "open", "in_progress", "completed", "rejected"]),
  verifiedAt: z.string().nullable(),
  dueAt: z.string(),
  handledBy: z.string().uuid().nullable(),
  handledAt: z.string().nullable(),
  resolutionNote: z.string().nullable(),
  customerId: z.string().uuid().nullable(),
  createdAt: z.string(),
});

export const CookieInventoryItem = z.object({
  name: z.string(),
  purpose: z.string(),
  duration: z.string(),
  category: z.literal("strictly_necessary"),
});

export type NotificationSender = z.infer<typeof NotificationSender>;
export type NotificationCustomerEvents = z.infer<typeof NotificationCustomerEvents>;
export type NotificationStaffEvents = z.infer<typeof NotificationStaffEvents>;
export type NotificationPreferences = z.infer<typeof NotificationPreferences>;
export type EmailLogEntry = z.infer<typeof EmailLogEntry>;
export type NotificationSettings = z.infer<typeof NotificationSettings>;
export type UpdateNotificationSettingsInput = z.infer<typeof UpdateNotificationSettingsInput>;

export type PolicyMark = z.infer<typeof PolicyMark>;
export type PolicyBlock = z.infer<typeof PolicyBlock>;
export type PolicyContent = z.infer<typeof PolicyContent>;
export type PolicySummaryItem = z.infer<typeof PolicySummaryItem>;
export type PolicyItem = PolicySummaryItem;
export type PolicyDetail = z.infer<typeof PolicyDetail>;
export type SavePolicyDraftInput = z.infer<typeof SavePolicyDraftInput>;
export type PolicyVersionItem = z.infer<typeof PolicyVersionItem>;
export type PolicyHandle = "refund" | "privacy" | "terms" | "shipping" | "legal_notice";

export type PrivacySettings = z.infer<typeof PrivacySettings>;
export type UpdatePrivacySettingsInput = z.infer<typeof UpdatePrivacySettingsInput>;
export type PrivacyRequestItem = z.infer<typeof PrivacyRequestItem>;
export type CookieInventoryItem = z.infer<typeof CookieInventoryItem>;

export const StoreGoogleSigninView = z.object({
  platformAllowed: z.boolean(),
  hasVerifiedDomain: z.boolean(),
  origins: z.array(z.string()),
  clientId: z.string().nullable(),
  enabled: z.boolean(),
  oneTapEnabled: z.boolean(),
  verified: z.boolean(),
  verifiedAt: z.string().nullable(),
  verifiedHost: z.string().nullable(),
  needsVerification: z.boolean(),
});
export type StoreGoogleSigninView = z.infer<typeof StoreGoogleSigninView>;

// --- Product bulk export and import (docs/PRODUCT-BULK-IO-PLAN.md) ---
const ProductImportVariantSchema = z.object({
  row: z.number().int(),
  sku: z.string().max(200).optional(),
  title: z.string().max(300).optional(),
  optionValues: z.array(z.string().max(200)).max(3),
  price: z.number().int().nonnegative().optional(),
  compareAtPrice: z.number().int().nonnegative().nullable().optional(),
  costPrice: z.number().int().nonnegative().nullable().optional(),
  barcode: z.string().max(100).optional(),
  weightGrams: z.number().int().nonnegative().optional(),
  trackInventory: z.boolean().optional(),
  allowBackorder: z.boolean().optional(),
  imageUrl: z.string().max(2000).optional(),
});
const ProductImportProductSchema = z.object({
  row: z.number().int(),
  handle: z.string().min(1).max(200),
  title: z.string().max(300).optional(),
  shortDescription: z.string().max(2000).optional(),
  description: z.string().max(50_000).optional(),
  status: z.enum(["draft", "active", "unlisted", "archived"]).optional(),
  primaryCategory: z.string().max(200).optional(),
  categories: z.array(z.string().max(200)).max(50).optional(),
  collections: z.array(z.string().max(200)).max(50).optional(),
  tags: z.array(z.string().max(100)).max(100).optional(),
  productType: z.string().max(200).optional(),
  hsn: z.string().max(50).optional(),
  seoTitle: z.string().max(300).optional(),
  seoDescription: z.string().max(1000).optional(),
  isFeatured: z.boolean().optional(),
  returnable: z.boolean().optional(),
  requiresShipping: z.boolean().optional(),
  optionNames: z.array(z.string().max(100)).max(3),
  variants: z.array(ProductImportVariantSchema).max(250),
  imageUrls: z.array(z.string().max(2000)).max(30),
  imageAlt: z.string().max(300).optional(),
  customFields: z.record(z.string(), z.string().max(50_000)),
  fields: z.array(z.string()).max(100),
});
const ProductImportErrorSchema = z.object({ row: z.number(), handle: z.string(), kind: z.enum(["row", "conflict", "image"]), message: z.string() });
const ProductImportRunSchema = z.object({
  id: z.string().uuid(),
  status: z.string(),
  conflictPolicy: z.enum(["skip", "update", "replace"]),
  mode: z.enum(["create_only", "update_only", "create_and_update"]),
  fileName: z.string().nullable(),
  productsTotal: z.number(),
  productsDone: z.number(),
  created: z.number(),
  updated: z.number(),
  skipped: z.number(),
  failed: z.number(),
  imagesTotal: z.number(),
  imagesDone: z.number(),
  imagesFailed: z.number(),
  errors: z.array(ProductImportErrorSchema),
  errorsTruncated: z.number(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
});

export const adminContract = {
  // B2B ordering (ADR-062)
  b2b: b2bAdminContract,
  search: adminSearchContract,

  markets: marketsContract,
  apps: appsContract,
  delhivery: delhiveryContract,
  bookings: bookingsContract,
  suppliers: suppliersContract,
  lookbooks: lookbooksContract,
  ai: aiContract,
  support: {
    list: oc.route({ method: "GET", path: "/admin/support/sessions" }).output(z.array(StoreSupportSession)),
    approve: oc
      .route({ method: "POST", path: "/admin/support/sessions/{id}/approve" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ ok: z.literal(true) })),
    deny: oc
      .route({ method: "POST", path: "/admin/support/sessions/{id}/deny" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ ok: z.literal(true) })),
    getStandingConsent: oc.route({ method: "GET", path: "/admin/support/standing-consent" }).output(z.object({ enabled: z.boolean() })),
    setStandingConsent: oc
      .route({ method: "PUT", path: "/admin/support/standing-consent" })
      .input(z.object({ enabled: z.boolean() }))
      .output(z.object({ enabled: z.boolean() })),
  },
  me: {
    get: oc.route({ method: "GET", path: "/admin/me" }).output(AdminMe),
  },
  account: {
    get: oc.route({ method: "GET", path: "/admin/account" }).output(AccountProfile),
    update: oc.route({ method: "PUT", path: "/admin/account" }).input(AccountProfileInput).output(AccountProfile),
    /** Step 1 of changing the sign-in email: sends a 6-digit code to the new address and another to the current one (re-enter the password if you have one). */
    requestEmailChange: oc
      .route({ method: "POST", path: "/admin/account/email/request" })
      .input(z.object({ newEmail: z.string().email().max(254), currentPassword: z.string().max(128).optional() }))
      .output(z.object({ newEmail: z.string(), oldEmail: z.string(), expiresInMinutes: z.number() })),
    /** Step 2: both codes (new and current address) move the sign-in email and sign the other devices out. */
    confirmEmailChange: oc
      .route({ method: "POST", path: "/admin/account/email/confirm" })
      .input(z.object({ code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"), oldCode: z.string().regex(/^\d{6}$/, "Enter the 6-digit code") }))
      .output(z.object({ email: z.string() })),
    sessions: oc.route({ method: "GET", path: "/admin/account/sessions" }).output(z.array(AccountSession)),
    revokeSession: oc
      .route({ method: "POST", path: "/admin/account/sessions/revoke" })
      .input(z.object({ id: z.string().min(1) }))
      .output(z.object({ revoked: z.boolean() })),
    revokeOtherSessions: oc.route({ method: "POST", path: "/admin/account/sessions/revoke-others" }).output(z.object({ count: z.number() })),
    securityEvents: oc.route({ method: "GET", path: "/admin/account/security-events" }).output(z.array(AccountSecurityEvent)),
    alerts: oc.route({ method: "GET", path: "/admin/account/alerts" }).output(z.array(AccountAlert)),
    setAlertMuted: oc
      .route({ method: "PUT", path: "/admin/account/alerts" })
      .input(z.object({ key: z.string().min(1).max(100), muted: z.boolean() }))
      .output(z.object({ ok: z.literal(true) })),
    /** "What's new": the latest changelog entries and whether this person has seen them (ADR-076). */
    whatsNew: oc.route({ method: "GET", path: "/admin/account/whats-new" }).output(WhatsNew),
    markWhatsNewSeen: oc.route({ method: "POST", path: "/admin/account/whats-new/seen" }).output(z.object({ ok: z.literal(true) })),
  },
  payments: {
    get: oc.route({ method: "GET", path: "/admin/payments" }).output(PaymentsStatus),
    saveRazorpay: oc
      .route({ method: "PUT", path: "/admin/payments/razorpay" })
      .input(
        z.object({
          keyId: z.string().min(6).max(100),
          keySecret: z.string().min(6).max(200),
          webhookSecret: z.string().min(6).max(200).optional(),
        }),
      )
      .output(PaymentsStatus),
    clearRazorpay: oc.route({ method: "DELETE", path: "/admin/payments/razorpay" }).output(PaymentsStatus),
  },
  socialAuth: {
    get: oc.route({ method: "GET", path: "/admin/social-auth/google" }).output(StoreGoogleSigninView),
    setClientId: oc
      .route({ method: "PUT", path: "/admin/social-auth/google/client-id" })
      .input(z.object({ clientId: z.string().min(10).max(200) }))
      .output(z.object({ ok: z.literal(true) })),
    update: oc
      .route({ method: "PATCH", path: "/admin/social-auth/google" })
      .input(z.object({ enabled: z.boolean().optional(), oneTapEnabled: z.boolean().optional() }))
      .output(z.object({ ok: z.literal(true) })),
    startVerification: oc
      .route({ method: "POST", path: "/admin/social-auth/google/verify" })
      .output(z.object({ url: z.string() })),
    disconnect: oc.route({ method: "DELETE", path: "/admin/social-auth/google" }).output(z.object({ ok: z.literal(true) })),
  },
  paymentProviders: {
    list: oc.route({ method: "GET", path: "/admin/payment-providers" }).output(z.array(StorePaymentProvider)),
    saveCredentials: oc
      .route({ method: "PUT", path: "/admin/payment-providers/{provider}/credentials" })
      .input(
        z.object({
          provider: z.enum(["razorpay", "stripe", "cashfree", "paypal"]),
          /** Razorpay key id (rzp_test_...), Cashfree App ID, PayPal Client ID, or the Stripe publishable key (pk_test_..., optional, needed for the card fields inside the checkout page). */
          // A Stripe publishable key is over 100 characters (pk_test_51 plus about 100 more), so the cap leaves room.
          keyId: z.string().min(6).max(300).optional(),
          /** Razorpay key secret, the Stripe secret key (sk_test_...), or the Cashfree secret key (cfsk_ma_test_...). */
          keySecret: z.string().min(6).max(300),
          webhookSecret: z.string().min(6).max(200).optional(),
          /** PayPal only: sandbox ("test") or live. PayPal keys do not say which. */
          mode: z.enum(["test", "live"]).optional(),
        }),
      )
      .output(StorePaymentProvider),
    clearCredentials: oc
      .route({ method: "DELETE", path: "/admin/payment-providers/{provider}/credentials" })
      .input(z.object({ provider: z.enum(["razorpay", "stripe", "cashfree", "paypal"]) }))
      .output(StorePaymentProvider.nullable()),
    test: oc
      .route({ method: "POST", path: "/admin/payment-providers/{provider}/test" })
      .input(z.object({ provider: z.enum(["razorpay", "stripe", "cashfree", "paypal"]) }))
      .output(
        z.object({
          ok: z.boolean(),
          mode: z.enum(["test", "live"]).optional(),
          error: z.string().optional(),
          provider: StorePaymentProvider,
        }),
      ),
    setActive: oc
      .route({ method: "POST", path: "/admin/payment-providers/{provider}/active" })
      .input(z.object({ provider: z.enum(["razorpay", "stripe", "cashfree", "paypal"]), active: z.boolean() }))
      .output(StorePaymentProvider),
  },
  paymentMethods: {
    list: oc
      .route({ method: "GET", path: "/admin/payment-methods" })
      .output(z.array(PaymentMethodItem)),
    updateCod: oc
      .route({ method: "PUT", path: "/admin/payment-methods/cod" })
      .input(UpdateCodInput)
      .output(PaymentMethodItem),
  },
  memberships: {
    list: oc
      .route({ method: "GET", path: "/admin/memberships" })
      .output(z.array(Membership)),
    roles: oc
      .route({ method: "GET", path: "/admin/memberships/roles" })
      .output(z.array(StoreRole)),
    updateRole: oc
      .route({ method: "PUT", path: "/admin/memberships/roles/{id}" })
      .input(z.object({ id: z.string().uuid(), permissions: z.array(z.string().max(60)).max(100) }))
      .output(StoreRole),
    resetRole: oc
      .route({ method: "POST", path: "/admin/memberships/roles/{id}/reset" })
      .input(z.object({ id: z.string().uuid() }))
      .output(StoreRole),
    setStatus: oc
      .route({ method: "POST", path: "/admin/memberships/{id}/status" })
      .input(z.object({ id: z.string().uuid(), status: z.enum(["active", "suspended"]) }))
      .output(z.object({ ok: z.literal(true) })),
    setRole: oc
      .route({ method: "PATCH", path: "/admin/memberships/{id}" })
      .input(z.object({ id: z.string().uuid(), roleId: z.string().uuid() }))
      .output(Membership),
    remove: oc
      .route({ method: "DELETE", path: "/admin/memberships/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ ok: z.literal(true) })),
    invitations: oc
      .route({ method: "GET", path: "/admin/memberships/invitations" })
      .output(z.array(StaffInvitation)),
    revokeInvitation: oc
      .route({ method: "DELETE", path: "/admin/memberships/invitations/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ ok: z.literal(true) })),
    invite: oc
      .route({ method: "POST", path: "/admin/memberships/invite" })
      .input(
        z.object({
          email: z.string().email(),
          roleId: z.string().uuid(),
        }),
      )
      .output(StaffInvitation),
    acceptInvite: oc
      .route({ method: "POST", path: "/admin/accept-invite" })
      .input(
        z.object({
          storeId: z.string().uuid(),
          token: z.string().min(20).max(200),
          name: z.string().min(1).max(120).optional(),
          password: z.string().min(10).max(128).optional(),
        }),
      )
      .output(z.object({ ok: z.literal(true), email: z.string() })),
  },
  settings: {
    get: oc
      .route({ method: "GET", path: "/admin/settings" })
      .output(StoreSettings),
    update: oc
      .route({ method: "PATCH", path: "/admin/settings" })
      .input(
        z.object({
          storeName: z.string().min(1).max(120).optional(),
          currency: z.string().min(3).max(3).optional(),
          timezone: StoreTimezone.optional(),
          unitSystem: z.enum(UNIT_SYSTEMS).optional(),
          weightUnit: z.enum(WEIGHT_UNITS).optional(),
          legalName: z.string().max(200).nullable().optional(),
          supportEmail: z.string().email().nullable().optional(),
          supportPhone: z.string().max(30).nullable().optional(),
          address: StoreAddress.nullable().optional(),
          orderPrefix: z.string().max(10).optional(),
          cod: z.object({ enabled: z.boolean(), feePaise: z.number().int().min(0).max(1_000_000) }).optional(),
          autoPublishReviews: z.boolean().optional(),
          tax: z
            .object({
              gstin: z.string().regex(GSTIN_PATTERN, "Enter a valid 15-character GSTIN").nullable(),
              sellerState: z.string().max(100).nullable(),
              pricesIncludeTax: z.boolean(),
            })
            .optional(),
        }),
      )
      .output(StoreSettings),
  },
  // --- Settings Overview (Settings rebuild Phases 0-1, docs/prompts/settings-rebuild-phase-0-1.md §C) ---
  settingsOverview: {
    get: oc
      .route({ method: "GET", path: "/admin/settings/overview" })
      .output(SettingsOverview),
  },
  settingsActivity: {
    list: oc
      .route({ method: "GET", path: "/admin/settings/activity" })
      .input(ListSettingsActivityInput.optional())
      .output(ListSettingsActivityOutput),
  },
  orderSettings: {
    get: oc
      .route({ method: "GET", path: "/admin/settings/orders" })
      .output(OrderSettings),
    update: oc
      .route({ method: "PUT", path: "/admin/settings/orders" })
      .input(UpdateOrderSettingsInput)
      .output(OrderSettings),
  },
  checkoutSettings: {
    get: oc
      .route({ method: "GET", path: "/admin/settings/checkout" })
      .output(CheckoutSettings),
    update: oc
      .route({ method: "PUT", path: "/admin/settings/checkout" })
      .input(UpdateCheckoutSettingsInput)
      .output(CheckoutSettings),
  },
  customerAccountSettings: {
    get: oc
      .route({ method: "GET", path: "/admin/settings/customer-accounts" })
      .output(CustomerAccountSettings),
    update: oc
      .route({ method: "PUT", path: "/admin/settings/customer-accounts" })
      .input(UpdateCustomerAccountSettingsInput)
      .output(CustomerAccountSettings),
  },
  taxSettings: {
    get: oc
      .route({ method: "GET", path: "/admin/settings/taxes" })
      .output(TaxSettings),
    update: oc
      .route({ method: "PUT", path: "/admin/settings/taxes" })
      .input(UpdateTaxSettingsInput)
      .output(TaxSettings),
  },
  taxClasses: {
    list: oc
      .route({ method: "GET", path: "/admin/settings/taxes/classes" })
      .output(z.array(TaxClassItem)),
    create: oc
      .route({ method: "POST", path: "/admin/settings/taxes/classes" })
      .input(CreateTaxClassInput)
      .output(TaxClassItem),
    update: oc
      .route({ method: "PATCH", path: "/admin/settings/taxes/classes/{id}" })
      .input(UpdateTaxClassInput)
      .output(TaxClassItem),
    delete: oc
      .route({ method: "DELETE", path: "/admin/settings/taxes/classes/{id}" })
      /** `replacementId`: the class that takes over the deleted class's products. */
      .input(z.object({ id: z.string().uuid(), replacementId: z.string().uuid().optional() }))
      .output(z.object({ ok: z.literal(true) })),
  },
  taxPlaces: {
    get: oc
      .route({ method: "GET", path: "/admin/settings/taxes/places" })
      .output(z.object({
        merchantCountry: z.string(),
        regions: z.record(z.string(), z.array(z.object({ code: z.string(), name: z.string() }))),
        registrations: z.array(z.object({ country: z.string(), region: z.string(), number: z.string() })),
      })),
    setRegistrations: oc
      .route({ method: "PUT", path: "/admin/settings/taxes/places/{country}/registrations" })
      .input(z.object({ country: z.string().length(2), rows: z.array(z.object({ region: z.string().max(10), number: z.string().trim().min(1).max(40) })).max(70) }))
      .output(z.object({ ok: z.literal(true) })),
    test: oc
      .route({ method: "POST", path: "/admin/settings/taxes/places/test" })
      .input(z.object({ country: z.string().length(2), region: z.string().max(40), taxClassId: z.string().uuid(), amount: z.number().int().min(0).max(1_000_000_000) }))
      .output(z.object({
        source: z.enum(["market", "gst", "none"]),
        marketName: z.string(),
        /** false while the market that holds the country is not live; "" name means no market sells there. */
        live: z.boolean(),
        currency: z.string(),
        included: z.boolean(),
        lines: z.array(z.object({ name: z.string(), rateBps: z.number(), amount: z.number() })),
        tax: z.number(),
      })),
  },
  notificationSettings: {
    get: oc
      .route({ method: "GET", path: "/admin/settings/notifications" })
      .output(NotificationSettings),
    update: oc
      .route({ method: "PUT", path: "/admin/settings/notifications" })
      .input(UpdateNotificationSettingsInput)
      .output(NotificationPreferences),
  },
  policies: {
    list: oc
      .route({ method: "GET", path: "/admin/settings/policies" })
      .output(z.array(PolicySummaryItem)),
    get: oc
      .route({ method: "GET", path: "/admin/settings/policies/{handle}" })
      .input(z.object({ handle: z.string() }))
      .output(PolicyDetail),
    saveDraft: oc
      .route({ method: "PUT", path: "/admin/settings/policies/draft" })
      .input(SavePolicyDraftInput)
      .output(PolicyDetail),
    publish: oc
      .route({ method: "POST", path: "/admin/settings/policies/{handle}/publish" })
      .input(z.object({ handle: z.enum(["refund", "privacy", "terms", "shipping", "legal_notice"]) }))
      .output(PolicyDetail),
    versions: oc
      .route({ method: "GET", path: "/admin/settings/policies/{handle}/versions" })
      .input(z.object({ handle: z.enum(["refund", "privacy", "terms", "shipping", "legal_notice"]) }))
      .output(z.array(PolicyVersionItem)),
    restoreDraft: oc
      .route({ method: "POST", path: "/admin/settings/policies/restore-draft" })
      .input(z.object({ handle: z.enum(["refund", "privacy", "terms", "shipping", "legal_notice"]), versionId: z.string().uuid() }))
      .output(PolicyDetail),
  },
  customerPrivacy: {
    getSettings: oc
      .route({ method: "GET", path: "/admin/settings/privacy" })
      .output(PrivacySettings),
    updateSettings: oc
      .route({ method: "PUT", path: "/admin/settings/privacy" })
      .input(UpdatePrivacySettingsInput)
      .output(PrivacySettings),
    saveConversionCredentials: oc
      .route({ method: "PUT", path: "/admin/settings/privacy/conversion-credentials" })
      .input(z.object({ metaAccessToken: z.string().trim().min(20).max(600).optional(), ga4ApiSecret: z.string().trim().min(8).max(100).optional() }))
      .output(PrivacySettings),
    clearConversionCredentials: oc
      .route({ method: "DELETE", path: "/admin/settings/privacy/conversion-credentials" })
      .input(z.object({ provider: z.enum(["meta", "ga4"]) }))
      .output(PrivacySettings),
    listRequests: oc
      .route({ method: "GET", path: "/admin/settings/privacy/requests" })
      .input(z.object({ status: z.enum(["pending_verification", "open", "in_progress", "completed", "rejected"]).optional() }).optional())
      .output(z.object({ items: z.array(PrivacyRequestItem), overdueCount: z.number().int() })),
    updateRequestStatus: oc
      .route({ method: "PATCH", path: "/admin/settings/privacy/requests/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          status: z.enum(["pending_verification", "open", "in_progress", "completed", "rejected"]),
          resolutionNote: z.string().max(1000).optional(),
        }),
      )
      .output(PrivacyRequestItem),
    exportCustomerData: oc
      .route({ method: "POST", path: "/admin/settings/privacy/requests/{id}/export" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean(), exportBundle: z.record(z.string(), z.unknown()) })),
    eraseCustomerData: oc
      .route({ method: "POST", path: "/admin/settings/privacy/requests/{id}/erase" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean(), mode: z.enum(["deleted", "anonymised", "no_customer"]) })),
    withdrawConsent: oc
      .route({ method: "POST", path: "/admin/settings/privacy/requests/{id}/withdraw-consent" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    cookieInventory: oc
      .route({ method: "GET", path: "/admin/settings/privacy/cookies" })
      .output(z.array(CookieInventoryItem)),
  },
  featureFlags: {
    list: oc
      .route({ method: "GET", path: "/admin/feature-flags" })
      .output(z.array(FeatureFlagItem)),
  },

  // Catalog: Products
  products: {
    /** One page of the bulk CSV export (a row per variant). Needs products.read and exports.run. */
    exportRows: oc
      .route({ method: "POST", path: "/admin/products/export" })
      .input(
        z.object({
          fields: z.union([z.literal("all"), z.array(z.string().max(100)).max(100)]),
          categoryIds: z.array(z.string().uuid()).max(100).optional(),
          productIds: z.array(z.string().uuid()).max(1000).optional(),
          status: z.enum(["draft", "active", "unlisted", "archived"]).optional(),
          search: z.string().max(200).optional(),
          cursor: z.string().uuid().optional(),
          limit: z.number().int().min(1).max(200).optional(),
        }),
      )
      .output(z.object({ header: z.array(z.string()), rows: z.array(z.array(z.string())), nextCursor: z.string().nullable(), products: z.number() })),
    /** Dry run of a product CSV import: classifies each product, writes nothing. */
    importPreview: oc
      .route({ method: "POST", path: "/admin/products/import/preview" })
      .input(z.object({ products: z.array(ProductImportProductSchema).max(10_000) }))
      .output(
        z.object({
          total: z.number(),
          toCreate: z.number(),
          existing: z.number(),
          skuConflicts: z.number(),
          unknownCategories: z.number(),
          images: z.number(),
          issues: z.array(ProductImportErrorSchema),
          items: z.array(z.object({ row: z.number(), handle: z.string(), title: z.string(), state: z.enum(["new", "exists", "sku_conflict", "unknown_category", "missing_price"]), detail: z.string().optional() })),
        }),
      ),
    importStart: oc
      .route({ method: "POST", path: "/admin/products/import" })
      .input(z.object({ total: z.number().int().min(1).max(10_000), conflictPolicy: z.enum(["skip", "update", "replace"]), mode: z.enum(["create_only", "update_only", "create_and_update"]), fileName: z.string().max(200).optional() }))
      .output(ProductImportRunSchema),
    importBatch: oc
      .route({ method: "POST", path: "/admin/products/import/{runId}/batch" })
      .input(z.object({ runId: z.string().uuid(), products: z.array(ProductImportProductSchema).min(1).max(50) }))
      .output(ProductImportRunSchema),
    importRun: oc
      .route({ method: "GET", path: "/admin/products/import/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(ProductImportRunSchema),
    importRuns: oc
      .route({ method: "GET", path: "/admin/product-imports" })
      .input(z.object({}).optional())
      .output(z.array(ProductImportRunSchema)),
    attachMedia: oc
      .route({ method: "POST", path: "/admin/products/{id}/media" })
      .input(z.object({ id: z.string().uuid(), mediaId: z.string().uuid(), alt: z.string().max(200).optional() }))
      .output(z.object({ id: z.string().uuid(), position: z.number(), isPrimary: z.boolean(), url: z.string().optional() })),
    detachMedia: oc
      .route({ method: "DELETE", path: "/admin/products/{id}/media/{productMediaId}" })
      .input(z.object({ id: z.string().uuid(), productMediaId: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    reorderMedia: oc
      .route({ method: "POST", path: "/admin/products/{id}/media/reorder" })
      .input(z.object({ id: z.string().uuid(), order: z.array(z.string().uuid()) }))
      .output(z.object({ success: z.boolean() })),
    updateMedia: oc
      .route({ method: "PATCH", path: "/admin/products/{id}/media/{productMediaId}" })
      .input(z.object({ id: z.string().uuid(), productMediaId: z.string().uuid(), alt: z.string().max(200).nullable().optional() }))
      .output(z.object({ success: z.boolean() })),
    list: oc
      .route({ method: "GET", path: "/admin/products" })
      .input(
        z
          .object({
            search: z.string().optional(),
            status: z.enum(["draft", "active", "unlisted", "archived"]).optional(),
            categoryId: z.string().uuid().optional(),
            /** Sellable stock: in_stock (>5), low (1-5) or out (0 or less). */
            stock: z.enum(["in_stock", "low", "out"]).optional(),
            createdFrom: z.string().optional(),
            createdTo: z.string().optional(),
            sort: z.enum(["created_desc", "created_asc", "updated_desc", "updated_asc", "title_asc", "title_desc"]).default("created_desc"),
            limit: z.number().int().min(1).max(100).default(50),
            offset: z.number().int().min(0).default(0),
          })
          .optional(),
      )
      .output(z.object({ items: z.array(Product), total: z.number() })),
    get: oc
      .route({ method: "GET", path: "/admin/products/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(ProductDetail),
    create: oc
      .route({ method: "POST", path: "/admin/products" })
      .input(
        z.object({
          title: z.string().min(1),
          slug: z.string().optional(),
          status: z.enum(["draft", "active", "unlisted", "archived"]).default("draft"),
          descriptionJson: z.unknown().optional(),
          shortDescription: z.string().optional(),
          brandId: z.string().uuid().optional(),
          productType: z.string().optional(),
          tags: z.array(z.string()).default([]),
          requiresShipping: z.boolean().default(true),
          kind: z.enum(["physical", "digital"]).default("physical"),
          isFeatured: z.boolean().default(false),
          priceOnRequest: z.boolean().default(false),
          returnable: z.boolean().default(true),
          taxClassId: z.string().uuid().nullable().optional(),
          hsn: z.string().nullable().optional(),
          seo: z.unknown().optional(),
          primaryCategoryId: z.string().uuid().optional(),
          extraCategoryIds: z.array(z.string().uuid()).optional(),
          collectionIds: z.array(z.string().uuid()).optional(),
          options: z
            .array(
              z.object({
                name: z.string().min(1),
                values: z.array(z.string()).min(1),
              }),
            )
            .optional(),
          variants: z
            .array(
              z.object({
                sku: z.string().min(1),
                title: z.string().min(1),
                price: z.number().int().min(0),
                compareAtPrice: z.number().int().min(0).optional(),
                costPrice: z.number().int().min(0).optional(),
                trackInventory: z.boolean().default(true),
                allowBackorder: z.boolean().default(false),
                preorderEnabled: z.boolean().default(false),
                preorderShipsOn: z.string().nullable().optional(),
                preorderMessage: z.string().max(200).nullable().optional(),
                optionValues: z.record(z.string(), z.string()).optional(),
                imageMediaId: z.string().uuid().optional(),
              }),
            )
            .optional(),
        }),
      )
      .output(ProductDetail),
    update: oc
      .route({ method: "PATCH", path: "/admin/products/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          title: z.string().min(1).optional(),
          slug: z.string().optional(),
          status: z.enum(["draft", "active", "unlisted", "archived"]).optional(),
          descriptionJson: z.unknown().optional(),
          shortDescription: z.string().optional(),
          brandId: z.string().uuid().nullable().optional(),
          productType: z.string().optional(),
          tags: z.array(z.string()).optional(),
          requiresShipping: z.boolean().optional(),
          kind: z.enum(["physical", "digital"]).optional(),
          isFeatured: z.boolean().optional(),
          priceOnRequest: z.boolean().optional(),
          returnable: z.boolean().optional(),
          taxClassId: z.string().uuid().nullable().optional(),
          hsn: z.string().nullable().optional(),
          seo: z.unknown().optional(),
          primaryCategoryId: z.string().uuid().nullable().optional(),
          extraCategoryIds: z.array(z.string().uuid()).optional(),
          collectionIds: z.array(z.string().uuid()).optional(),
        }),
      )
      .output(ProductDetail),
    /** Bulk editor: up to 250 products with variants, stock at the default location and custom fields. */
    getMany: oc
      .route({ method: "POST", path: "/admin/products/bulk/get" })
      .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(250) }))
      .output(
        z.object({
          items: z.array(ProductDetail),
          locationId: z.string().uuid().nullable(),
          stock: z.record(z.string(), z.number()),
          customFields: z.object({ enabled: z.boolean(), definitions: z.array(CustomFieldDefinition), values: z.record(z.string(), z.record(z.string(), z.unknown())) }),
        }),
      ),
    /** Bulk editor save: up to 100 products, one result per product (a failure never blocks the others). */
    bulkUpdate: oc
      .route({ method: "POST", path: "/admin/products/bulk/update" })
      .input(z.object({ items: z.array(BulkProductItem).min(1).max(100) }))
      .output(BulkResults),
    delete: oc
      .route({ method: "DELETE", path: "/admin/products/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    /**
     * Variant builder: replaces the product's options (max 3, 30 values each, 250 variants) and creates the missing
     * variants. Existing matching variants are kept; variants outside the grid are never deleted here.
     */
    setOptions: oc
      .route({ method: "PUT", path: "/admin/products/{id}/options" })
      .input(
        z.object({
          id: z.string().uuid(),
          options: z.array(z.object({ name: z.string().min(1).max(40), values: z.array(z.string().max(40)).min(1).max(30) })).max(3),
          defaultPriceMinor: z.number().int().min(0).optional(),
        }),
      )
      .output(ProductDetail),
  },

  // Catalog: Custom fields (ADR-034). Growth plan and above.
  customFields: {
    listDefinitions: oc
      .route({ method: "GET", path: "/admin/custom-fields" })
      .input(z.object({ resourceType: CustomFieldResource, includeArchived: z.boolean().optional() }))
      .output(z.object({ enabled: z.boolean(), definitions: z.array(CustomFieldDefinition) })),
    createDefinition: oc
      .route({ method: "POST", path: "/admin/custom-fields" })
      .input(
        z.object({
          resourceType: CustomFieldResource,
          name: z.string().trim().min(1).max(80),
          key: z.string().trim().max(40).optional(),
          type: CustomFieldType,
          helpText: z.string().max(200).nullable().optional(),
          required: z.boolean().optional(),
          showOnStorefront: z.boolean().optional(),
          options: z.array(z.object({ value: z.string().max(60).optional(), label: z.string().max(60) })).max(50).optional(),
        }),
      )
      .output(CustomFieldDefinition),
    updateDefinition: oc
      .route({ method: "PATCH", path: "/admin/custom-fields/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          name: z.string().trim().min(1).max(80).optional(),
          helpText: z.string().max(200).nullable().optional(),
          required: z.boolean().optional(),
          showOnStorefront: z.boolean().optional(),
          options: z.array(z.object({ value: z.string().max(60).optional(), label: z.string().max(60) })).max(50).optional(),
          position: z.number().int().min(0).max(10_000).optional(),
        }),
      )
      .output(CustomFieldDefinition),
    setArchived: oc
      .route({ method: "POST", path: "/admin/custom-fields/{id}/archive" })
      .input(z.object({ id: z.string().uuid(), archived: z.boolean() }))
      .output(CustomFieldDefinition),
    getValues: oc
      .route({ method: "GET", path: "/admin/custom-fields/values" })
      .input(z.object({ resourceType: CustomFieldResource, resourceId: z.string().uuid() }))
      .output(ResourceCustomFields),
    setValues: oc
      .route({ method: "PUT", path: "/admin/custom-fields/values" })
      .input(z.object({ resourceType: CustomFieldResource, resourceId: z.string().uuid(), values: z.record(z.string().uuid(), z.unknown()) }))
      .output(ResourceCustomFields),
  },

  // Catalog: Variants
  variants: {
    update: oc
      .route({ method: "PATCH", path: "/admin/variants/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          sku: z.string().min(1).optional(),
          title: z.string().min(1).optional(),
          price: z.number().int().min(0).optional(),
          compareAtPrice: z.number().int().min(0).nullable().optional(),
          costPrice: z.number().int().min(0).nullable().optional(),
          trackInventory: z.boolean().optional(),
          allowBackorder: z.boolean().optional(),
          preorderEnabled: z.boolean().optional(),
          preorderShipsOn: z.string().nullable().optional(),
          preorderMessage: z.string().max(200).nullable().optional(),
          imageMediaId: z.string().uuid().nullable().optional(),
          barcode: z.string().max(64).nullable().optional(),
          /** Weight in grams (whole grams, up to 1,000 kg). Used for weight-based shipping rates. */
          weightGrams: z.number().int().min(0).max(1_000_000).nullable().optional(),
          /** Package size in centimetres. */
          dimensions: z
            .object({
              lengthCm: z.number().min(0).max(1000).optional(),
              widthCm: z.number().min(0).max(1000).optional(),
              heightCm: z.number().min(0).max(1000).optional(),
            })
            .nullable()
            .optional(),
          optionValues: z.record(z.string().max(40), z.string().max(40)).nullable().optional(),
        }),
      )
      .output(ProductVariant),
    create: oc
      .route({ method: "POST", path: "/admin/products/{productId}/variants" })
      .input(
        z.object({
          productId: z.string().uuid(),
          sku: z.string().min(1).max(64),
          title: z.string().min(1).max(200),
          price: z.number().int().min(0),
          compareAtPrice: z.number().int().min(0).optional(),
          costPrice: z.number().int().min(0).optional(),
          barcode: z.string().max(64).nullable().optional(),
          weightGrams: z.number().int().min(0).max(1_000_000).nullable().optional(),
          dimensions: z
            .object({
              lengthCm: z.number().min(0).max(1000).optional(),
              widthCm: z.number().min(0).max(1000).optional(),
              heightCm: z.number().min(0).max(1000).optional(),
            })
            .nullable()
            .optional(),
          optionValues: z.record(z.string().max(40), z.string().max(40)).optional(),
          trackInventory: z.boolean().optional(),
          allowBackorder: z.boolean().optional(),
          imageMediaId: z.string().uuid().optional(),
        }),
      )
      .output(ProductVariant),
    /** Deletes a variant that was never sold; refused when it is on an order or is the product's last variant. */
    delete: oc
      .route({ method: "DELETE", path: "/admin/variants/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
  },

  // Catalog: Categories
  categories: {
    list: oc
      .route({ method: "GET", path: "/admin/categories" })
      .input(
        z
          .object({
            parentId: z.string().uuid().nullable().optional(),
            status: z.enum(["all", "active", "featured", "inactive"]).optional(),
            search: z.string().optional(),
          })
          .optional(),
      )
      .output(z.array(Category)),
    stats: oc
      .route({ method: "GET", path: "/admin/categories/stats" })
      .output(CategoryStats),
    get: oc
      .route({ method: "GET", path: "/admin/categories/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(CategoryDetail),
    create: oc
      .route({ method: "POST", path: "/admin/categories" })
      .input(
        z.object({
          name: z.string().min(1),
          slug: z.string().optional(),
          description: z.string().max(500).optional(),
          descriptionJson: RichDescription.nullable().optional(),
          parentId: z.string().uuid().nullable().optional(),
          imageMediaId: z.string().uuid().nullable().optional(),
          position: z.number().int().default(0),
          isActive: z.boolean().default(true),
          isFeatured: z.boolean().default(false),
          type: z.enum(["manual", "automated"]).default("manual"),
          match: z.enum(["all", "any"]).default("all"),
          rules: z.array(z.lazy(() => CollectionRule)).optional(),
          sortOrder: z.string().default("manual"),
          /** Manual categories: the assigned products, in order. */
          productIds: z.array(z.string().uuid()).optional(),
          seo: CategorySeo.optional(),
        }),
      )
      .output(CategoryDetail),
    update: oc
      .route({ method: "PATCH", path: "/admin/categories/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          name: z.string().min(1).optional(),
          slug: z.string().optional(),
          description: z.string().max(500).nullable().optional(),
          descriptionJson: RichDescription.nullable().optional(),
          parentId: z.string().uuid().nullable().optional(),
          imageMediaId: z.string().uuid().nullable().optional(),
          position: z.number().int().optional(),
          isActive: z.boolean().optional(),
          isFeatured: z.boolean().optional(),
          type: z.enum(["manual", "automated"]).optional(),
          match: z.enum(["all", "any"]).optional(),
          rules: z.array(z.lazy(() => CollectionRule)).nullable().optional(),
          sortOrder: z.string().optional(),
          productIds: z.array(z.string().uuid()).optional(),
          seo: CategorySeo.nullable().optional(),
        }),
      )
      .output(CategoryDetail),
    bulkUpdate: oc
      .route({ method: "POST", path: "/admin/categories/bulk/update" })
      .input(z.object({ items: z.array(BulkCategoryItem).min(1).max(100) }))
      .output(BulkResults),
    delete: oc
      .route({ method: "DELETE", path: "/admin/categories/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
  },

  // Catalog: Collections
  collections: {
    list: oc
      .route({ method: "GET", path: "/admin/collections" })
      .input(
        z
          .object({
            status: z.enum(["all", "active", "draft"]).optional(),
            type: z.enum(["all", "manual", "automated"]).optional(),
            search: z.string().optional(),
          })
          .optional(),
      )
      .output(z.array(Collection)),
    stats: oc
      .route({ method: "GET", path: "/admin/collections/stats" })
      .output(CollectionStats),
    get: oc
      .route({ method: "GET", path: "/admin/collections/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(CollectionDetail),
    create: oc
      .route({ method: "POST", path: "/admin/collections" })
      .input(
        z.object({
          title: z.string().min(1),
          slug: z.string().optional(),
          description: z.string().max(300).optional(),
          descriptionJson: RichDescription.nullable().optional(),
          imageMediaId: z.string().uuid().nullable().optional(),
          type: z.enum(["manual", "automated"]).default("manual"),
          match: z.enum(["all", "any"]).default("all"),
          rules: z.array(CollectionRule).optional(),
          sortOrder: z
            .enum([
              "manual",
              "best_selling",
              "title_asc",
              "title_desc",
              "price_asc",
              "price_desc",
              "created_desc",
              "created_asc",
            ])
            .default("manual"),
          published: z.boolean().default(true),
          indexable: z.boolean().default(false),
          seo: CollectionSeo.optional(),
          productIds: z.array(z.string().uuid()).optional(),
        }),
      )
      .output(CollectionDetail),
    update: oc
      .route({ method: "PATCH", path: "/admin/collections/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          title: z.string().min(1).optional(),
          slug: z.string().optional(),
          description: z.string().max(300).nullable().optional(),
          descriptionJson: RichDescription.nullable().optional(),
          imageMediaId: z.string().uuid().nullable().optional(),
          type: z.enum(["manual", "automated"]).optional(),
          match: z.enum(["all", "any"]).optional(),
          rules: z.array(CollectionRule).nullable().optional(),
          sortOrder: z
            .enum([
              "manual",
              "best_selling",
              "title_asc",
              "title_desc",
              "price_asc",
              "price_desc",
              "created_desc",
              "created_asc",
            ])
            .optional(),
          published: z.boolean().optional(),
          indexable: z.boolean().optional(),
          seo: CollectionSeo.nullable().optional(),
          productIds: z.array(z.string().uuid()).optional(),
        }),
      )
      .output(CollectionDetail),
    bulkUpdate: oc
      .route({ method: "POST", path: "/admin/collections/bulk/update" })
      .input(z.object({ items: z.array(BulkCollectionItem).min(1).max(100) }))
      .output(BulkResults),
    delete: oc
      .route({ method: "DELETE", path: "/admin/collections/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
  },

  // Catalog: Brands
  brands: {
    list: oc
      .route({ method: "GET", path: "/admin/brands" })
      .input(z.object({ search: z.string().optional() }).optional())
      .output(z.array(Brand)),
    stats: oc
      .route({ method: "GET", path: "/admin/brands/stats" })
      .output(BrandStats),
    get: oc
      .route({ method: "GET", path: "/admin/brands/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(Brand),
    create: oc
      .route({ method: "POST", path: "/admin/brands" })
      .input(
        z.object({
          name: z.string().min(1),
          slug: z.string().optional(),
          logoMediaId: z.string().uuid().nullable().optional(),
        }),
      )
      .output(Brand),
    update: oc
      .route({ method: "PATCH", path: "/admin/brands/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          name: z.string().min(1).optional(),
          slug: z.string().optional(),
          logoMediaId: z.string().uuid().nullable().optional(),
        }),
      )
      .output(Brand),
    delete: oc
      .route({ method: "DELETE", path: "/admin/brands/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean(), affectedProducts: z.number().int() })),
  },

  // Catalog: Locations
  locations: {
    list: oc
      .route({ method: "GET", path: "/admin/locations" })
      .input(z.object({ status: z.enum(["all", "active", "inactive"]).optional() }).optional())
      .output(z.array(Location)),
    stats: oc
      .route({ method: "GET", path: "/admin/locations/stats" })
      .output(LocationStats),
    get: oc
      .route({ method: "GET", path: "/admin/locations/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(Location),
    create: oc
      .route({ method: "POST", path: "/admin/locations" })
      .input(
        z.object({
          name: z.string().min(1),
          address: LocationAddress.optional(),
          pincode: z.string().optional(),
          isDefault: z.boolean().default(false),
          isActive: z.boolean().default(true),
        }),
      )
      .output(Location),
    update: oc
      .route({ method: "PATCH", path: "/admin/locations/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          name: z.string().min(1).optional(),
          address: LocationAddress.nullable().optional(),
          pincode: z.string().nullable().optional(),
          isDefault: z.boolean().optional(),
          isActive: z.boolean().optional(),
        }),
      )
      .output(Location),
    delete: oc
      .route({ method: "DELETE", path: "/admin/locations/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
  },

  // Contact-form inbox and newsletter leads
  forms: {
    list: oc
      .route({ method: "GET", path: "/admin/form-submissions" })
      .input(z.object({ status: z.enum(["new", "read", "archived"]).optional(), search: z.string().optional(), formId: z.string().uuid().optional(), limit: z.number().int().min(1).max(100).default(25), offset: z.number().int().min(0).default(0) }).optional())
      .output(
        z.object({
          items: z.array(
            z.object({
              id: z.string().uuid(),
              reference: z.string(),
              formId: z.string().uuid().nullable(),
              formName: z.string(),
              name: z.string(),
              email: z.string(),
              phone: z.string().nullable(),
              choice: z.string().nullable(),
              choiceLabel: z.string().nullable(),
              message: z.string().nullable(),
              answers: z.array(z.object({ id: z.string(), kind: z.string(), label: z.string(), value: z.string() })).nullable(),
              recipientEmail: z.string().nullable(),
              status: z.enum(["new", "read", "archived"]),
              createdAt: z.string(),
            }),
          ),
          total: z.number(),
          unread: z.number(),
        }),
      ),
    setStatus: oc
      .route({ method: "POST", path: "/admin/form-submissions/set-status" })
      .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(200), status: z.enum(["new", "read", "archived"]) }))
      .output(z.object({ count: z.number() })),
    delete: oc
      .route({ method: "POST", path: "/admin/form-submissions/delete" })
      .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }))
      .output(z.object({ count: z.number() })),
  },
  leads: {
    list: oc
      .route({ method: "GET", path: "/admin/leads" })
      .input(z.object({ status: z.enum(["subscribed", "unsubscribed"]).optional(), source: z.string().optional(), search: z.string().optional(), limit: z.number().int().min(1).max(100).default(25), offset: z.number().int().min(0).default(0) }).optional())
      .output(
        z.object({
          items: z.array(z.object({ id: z.string().uuid(), email: z.string(), status: z.enum(["subscribed", "unsubscribed"]), source: z.string(), consentAt: z.string(), unsubscribedAt: z.string().nullable() })),
          total: z.number(),
          sources: z.array(z.string()),
        }),
      ),
    unsubscribe: oc
      .route({ method: "POST", path: "/admin/leads/{id}/unsubscribe" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
  },

  // Reviews (Phase E)
  reviews: {
    list: oc
      .route({ method: "GET", path: "/admin/reviews" })
      .input(
        z
          .object({
            productId: z.string().uuid().optional(),
            status: z.enum(["all", "published", "on_hold", "spam", "archived", "replied", "awaiting_reply"]).optional(),
            rating: z.number().int().min(1).max(5).optional(),
            search: z.string().optional(),
            dateFrom: z.string().optional(),
            dateTo: z.string().optional(),
            limit: z.number().int().min(1).max(100).default(50),
            offset: z.number().int().min(0).default(0),
          })
          .optional(),
      )
      .output(z.object({ items: z.array(Review), total: z.number() })),
    stats: oc
      .route({ method: "GET", path: "/admin/reviews/stats" })
      .input(z.object({ productId: z.string().uuid().optional() }).optional())
      .output(ReviewStats),
    get: oc
      .route({ method: "GET", path: "/admin/reviews/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(Review),
    publish: oc
      .route({ method: "POST", path: "/admin/reviews/{id}/publish" })
      .input(z.object({ id: z.string().uuid() }))
      .output(Review),
    hold: oc
      .route({ method: "POST", path: "/admin/reviews/{id}/hold" })
      .input(z.object({ id: z.string().uuid() }))
      .output(Review),
    delete: oc
      .route({ method: "DELETE", path: "/admin/reviews/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    reply: oc
      .route({ method: "POST", path: "/admin/reviews/{id}/reply" })
      .input(z.object({ id: z.string().uuid(), replyText: z.string().trim().max(1000) }))
      .output(Review),
    bulkPublish: oc
      .route({ method: "POST", path: "/admin/reviews/bulk-publish" })
      .input(z.object({ ids: z.array(z.string().uuid()).min(1) }))
      .output(z.object({ count: z.number() })),
    bulkHold: oc
      .route({ method: "POST", path: "/admin/reviews/bulk-hold" })
      .input(z.object({ ids: z.array(z.string().uuid()).min(1) }))
      .output(z.object({ count: z.number() })),
    bulkDelete: oc
      .route({ method: "POST", path: "/admin/reviews/bulk-delete" })
      .input(z.object({ ids: z.array(z.string().uuid()).min(1) }))
      .output(z.object({ count: z.number() })),
    /** Approve (published), put on hold, mark as spam or archive, for one or many reviews. */
    setStatus: oc
      .route({ method: "POST", path: "/admin/reviews/set-status" })
      .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(500), status: z.enum(["published", "on_hold", "spam", "archived"]) }))
      .output(z.object({ count: z.number() })),
    /** A review the store writes itself (for example one collected off-site). */
    create: oc
      .route({ method: "POST", path: "/admin/reviews" })
      .input(
        z.object({
          productId: z.string().uuid(),
          reviewerName: z.string().trim().min(1).max(120),
          rating: z.number().int().min(1).max(5),
          title: z.string().trim().max(160).optional(),
          body: z.string().trim().min(1).max(4000),
          status: z.enum(["published", "on_hold"]).default("published"),
          /** ISO date to show as the review date; defaults to now. */
          reviewedAt: z.string().optional(),
        }),
      )
      .output(Review),
    /** Imports reviews parsed from a CSV in the browser. Products are matched by their handle (slug). */
    import: oc
      .route({ method: "POST", path: "/admin/reviews/import" })
      .input(
        z.object({
          dryRun: z.boolean().default(false),
          rows: z
            .array(
              z.object({
                productHandle: z.string().trim().min(1).max(200),
                reviewerName: z.string().trim().max(120).default(""),
                rating: z.number().int().min(1).max(5),
                title: z.string().trim().max(160).optional(),
                body: z.string().trim().min(1).max(4000),
                status: z.enum(["published", "on_hold", "spam", "archived"]).default("published"),
                reviewedAt: z.string().optional(),
              }),
            )
            .min(1)
            .max(500),
        }),
      )
      .output(z.object({ created: z.number(), skipped: z.number(), errors: z.array(z.object({ row: z.number(), message: z.string() })) })),
  },

  // Inventory
  inventory: {
    list: oc
      .route({ method: "GET", path: "/admin/inventory" })
      .input(
        z
          .object({
            locationId: z.string().uuid().optional(),
            search: z.string().optional(),
            stock: z.enum(["in_stock", "low", "out"]).optional(),
            sort: z.enum(["product_asc", "product_desc", "on_hand_desc", "on_hand_asc", "available_desc", "available_asc"]).default("product_asc"),
            limit: z.number().int().min(1).max(100).default(50),
            offset: z.number().int().min(0).default(0),
          })
          .optional(),
      )
      .output(z.object({ items: z.array(InventoryLevelItem), total: z.number() })),
    adjust: oc
      .route({ method: "POST", path: "/admin/inventory/adjust" })
      .input(
        z.object({
          variantId: z.string().uuid(),
          locationId: z.string().uuid(),
          quantityDelta: z.number().int(),
          reason: z.enum(["received", "sold", "damaged", "returned", "correction", "transfer"]),
          notes: z.string().optional(),
        }),
      )
      .output(z.object({ success: z.boolean(), newOnHand: z.number() })),
    clearReserved: oc
      .route({ method: "POST", path: "/admin/inventory/reservations/clear" })
      .input(z.object({ variantId: z.string().uuid(), locationId: z.string().uuid() }))
      .output(z.object({ released: z.number().int(), reserved: z.number().int() })),
    reservations: oc
      .route({ method: "GET", path: "/admin/inventory/reservations" })
      .input(
        z.object({
          variantId: z.string().uuid(),
          locationId: z.string().uuid(),
          limit: z.number().int().min(1).max(100).default(25),
          offset: z.number().int().min(0).default(0),
        }),
      )
      .output(
        z.object({
          reserved: z.number().int(),
          held: z.number().int(),
          unlinked: z.number().int(),
          total: z.number().int(),
          items: z.array(
            z.object({
              id: z.string().uuid(),
              quantity: z.number().int(),
              createdAt: z.string(),
              expiresAt: z.string(),
              order: z.object({ id: z.string().uuid(), number: z.string(), customerName: z.string().nullable(), paymentPending: z.boolean() }).nullable(),
            }),
          ),
        }),
      ),
  },

  // Media
  // Media (MEDIA-LIBRARY-PLAN §7)
  media: {
    list: oc
      .route({ method: "GET", path: "/admin/media" })
      .input(
        z
          .object({
            cursor: z.string().optional(),
            limit: z.number().int().min(1).max(100).default(40),
            q: z.string().optional(),
            kinds: z.array(MediaKindSchema).optional(),
            usage: z.enum(["any", "used", "unused"]).optional(),
            trash: z.boolean().default(false),
            sort: z.enum(["newest", "oldest", "name", "largest"]).optional(),
            // Backward-compatibility
            folder: z.string().optional(),
            offset: z.number().int().min(0).optional(),
          })
          .optional(),
      )
      .output(
        z.object({
          items: z.array(MediaItem),
          nextCursor: z.string().nullable().optional(),
          total: z.number(),
        }),
      ),
    get: oc
      .route({ method: "GET", path: "/admin/media/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(MediaDetailItem),
    usage: oc
      .route({ method: "GET", path: "/admin/media/usage" })
      .output(MediaUsageReport),
    requestUpload: oc
      .route({ method: "POST", path: "/admin/media/request-upload" })
      .input(
        z.object({
          filename: z.string().min(1),
          mime: z.string().min(1),
          bytes: z.number().int().min(1),
          folder: z.string().default("products"),
        }),
      )
      .output(PresignedUploadResponse),
    create: oc
      .route({ method: "POST", path: "/admin/media" })
      .input(
        z.object({
          storageKey: z.string().min(1),
          mime: z.string().min(1),
          bytes: z.number().int().min(1),
          filename: z.string().min(1).optional(),
          title: z.string().optional(),
          durationMs: z.number().int().optional(),
          width: z.number().int().optional(),
          height: z.number().int().optional(),
          alt: z.string().optional(),
          caption: z.string().optional(),
          folder: z.string().default("products"),
          cfImageId: z.string().optional(),
          sha256: z.string().regex(/^[0-9a-f]{64}$/i).optional(),
        }),
      )
      .output(MediaItem),
    findDuplicates: oc
      .route({ method: "POST", path: "/admin/media/find-duplicates" })
      .input(
        z.object({
          hashes: z.array(z.string().regex(/^[0-9a-f]{64}$/i)).min(1).max(100),
        }),
      )
      .output(
        z.object({
          matches: z.array(
            z.object({
              sha256: z.string(),
              existing: MediaItem,
            }),
          ),
        }),
      ),
    upload: oc
      .route({ method: "POST", path: "/admin/media/upload" })
      .input(
        z.object({
          filename: z.string().min(1),
          mime: z.string().min(1),
          data: z.string().min(1),
          title: z.string().optional(),
          durationMs: z.number().int().optional(),
          folder: z.string().default("products"),
          alt: z.string().optional(),
          caption: z.string().optional(),
        }),
      )
      .output(MediaItem),
    update: oc
      .route({ method: "PATCH", path: "/admin/media/{id}" })
      .input(
        z
          .object({
            id: z.string().uuid(),
            title: z.string().max(255).optional(),
            alt: z.string().max(512).optional(),
            caption: z.string().max(1000).optional(),
            focalX: z.number().nullable().optional(),
            focalY: z.number().nullable().optional(),
          })
          .refine(
            (data) => {
              if (data.focalX === null || data.focalY === null) {
                return data.focalX === null && data.focalY === null;
              }
              if (data.focalX !== undefined && data.focalY !== undefined) {
                return (
                  typeof data.focalX === "number" &&
                  typeof data.focalY === "number" &&
                  data.focalX >= 0 &&
                  data.focalX <= 1 &&
                  data.focalY >= 0 &&
                  data.focalY <= 1
                );
              }
              return data.focalX === undefined && data.focalY === undefined;
            },
            {
              message: "focalX and focalY must either both be null or both be numbers between 0 and 1",
            },
          ),
      )
      .output(MediaItem),
    replace: oc
      .route({ method: "POST", path: "/admin/media/{id}/replace" })
      .input(
        z.object({
          id: z.string().uuid(),
          storageKey: z.string().min(1),
          mime: z.string().min(1),
          bytes: z.number().int().positive(),
          filename: z.string().max(255).optional(),
          durationMs: z.number().int().min(0).optional(),
        }),
      )
      .output(MediaItem),
    trash: oc
      .route({ method: "POST", path: "/admin/media/trash" })
      .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }))
      .output(
        z.object({
          trashed: z.number(),
          used: z.array(z.object({ id: z.string().uuid(), usageCount: z.number() })),
        }),
      ),
    restore: oc
      .route({ method: "POST", path: "/admin/media/restore" })
      .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }))
      .output(z.object({ restored: z.number() })),
    deletePermanent: oc
      .route({ method: "POST", path: "/admin/media/delete-permanent" })
      .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }))
      .output(
        z.object({
          deleted: z.number(),
          blocked: z.array(
            z.object({
              id: z.string().uuid(),
              usages: z.array(MediaUsageReference),
            }),
          ),
        }),
      ),
    delete: oc
      .route({ method: "DELETE", path: "/admin/media/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
  },

  // Branding
  branding: {
    get: oc
      .route({ method: "GET", path: "/admin/branding" })
      .output(BrandSettings),
    update: oc
      .route({ method: "PATCH", path: "/admin/branding" })
      .input(UpdateBrandSettingsInput)
      .output(BrandSettings),
    publish: oc
      .route({ method: "POST", path: "/admin/branding/publish" })
      .output(z.object({ version: z.number() })),
  },

  // Themes
  themes: {
    get: oc
      .route({ method: "GET", path: "/admin/theme" })
      .output(Theme),
    update: oc
      .route({ method: "PATCH", path: "/admin/theme" })
      .input(
        z.object({
          tokens: z.record(z.string(), z.unknown()).optional(),
          settings: z.record(z.string(), z.unknown()).optional(),
        }),
      )
      .output(Theme),
    library: oc
      .route({ method: "GET", path: "/admin/themes/library" })
      .output(z.array(ThemeLibraryItem)),
    preview: oc
      .route({ method: "GET", path: "/admin/themes/{code}/preview" })
      .input(z.object({ code: z.string().min(1).max(80) }))
      .output(ThemeView),
    // Installed themes: drafts the store can customise, publish or delete. The live theme is separate.
    copies: oc
      .route({ method: "GET", path: "/admin/themes/copies" })
      .output(z.array(z.object({ id: z.string().uuid(), name: z.string(), templateCode: z.string(), templateVersion: z.number(), createdAt: z.string() }))),
    install: oc
      .route({ method: "POST", path: "/admin/themes/install" })
      .input(z.object({ code: z.string().min(1).max(80) }))
      .output(z.object({ id: z.string().uuid(), name: z.string() })),
    live: oc
      .route({ method: "GET", path: "/admin/themes/live" })
      .output(z.object({ name: z.string(), templateCode: z.string(), version: z.number(), updateVersion: z.number().nullable() }).nullable()),
    // Updates the live theme; the theme as it was is kept in the installed list.
    upgrade: oc.route({ method: "POST", path: "/admin/themes/upgrade" }).output(z.object({ name: z.string(), version: z.number() })),
    // `id` null means the live theme.
    duplicate: oc.route({ method: "POST", path: "/admin/themes/duplicate" }).input(z.object({ id: z.string().uuid().nullable() })).output(z.object({ id: z.string().uuid(), name: z.string() })),
    rename: oc.route({ method: "POST", path: "/admin/themes/rename" }).input(z.object({ id: z.string().uuid().nullable(), name: z.string().min(1).max(80) })).output(z.object({ ok: z.literal(true) })),
    getCopy: oc.route({ method: "GET", path: "/admin/themes/copies/{id}" }).input(z.object({ id: z.string().uuid() })).output(ThemeView),
    saveCopy: oc
      .route({ method: "POST", path: "/admin/themes/copies/{id}" })
      .input(z.object({ id: z.string().uuid(), pages: z.record(z.string(), z.array(z.unknown())), tokens: z.record(z.string(), z.unknown()).optional() }))
      .output(z.object({ ok: z.literal(true) })),
    publishCopy: oc.route({ method: "POST", path: "/admin/themes/copies/{id}/publish" }).input(z.object({ id: z.string().uuid() })).output(z.object({ name: z.string() })),
    deleteCopy: oc.route({ method: "POST", path: "/admin/themes/copies/{id}/delete" }).input(z.object({ id: z.string().uuid() })).output(z.object({ ok: z.literal(true) })),
    // A short-lived link that shows a theme on a storefront page of its own.
    previewLink: oc
      .route({ method: "POST", path: "/admin/themes/preview-link" })
      .input(z.object({ kind: z.enum(["template", "copy", "live"]), ref: z.string().max(80).default("") }))
      .output(z.object({ url: z.string() })),
    activate: oc
      .route({ method: "POST", path: "/admin/themes/activate" })
      .input(z.object({ code: z.string().min(1).max(80) }))
      .output(z.object({ code: z.string(), name: z.string(), version: z.number(), pages: z.array(z.string()) })),
  },

  // Pages
  pages: {
    list: oc
      .route({ method: "GET", path: "/admin/pages" })
      .output(z.array(PageItem)),
    get: oc
      .route({ method: "GET", path: "/admin/pages/{id}" })
      .input(z.object({ id: z.string().uuid(), draft: z.boolean().optional() }))
      .output(PageDetail),
    versions: oc
      .route({ method: "GET", path: "/admin/pages/{id}/versions" })
      .input(z.object({ id: z.string().uuid(), limit: z.number().int().min(1).max(100).optional(), before: z.string().optional() }))
      .output(z.array(PageVersionItem)),
    // One saved version's blocks, for previewing it before a restore.
    version: oc
      .route({ method: "GET", path: "/admin/pages/{id}/versions/{versionId}" })
      .input(z.object({ id: z.string().uuid(), versionId: z.string().uuid() }))
      .output(PageVersionDetail),
    // Resolves store data (products, collections) for data-driven blocks in the visual editor.
    blockData: oc
      .route({ method: "POST", path: "/admin/pages/block-data" })
      .input(z.object({ blocks: z.array(z.unknown()) }))
      .output(z.object({ data: z.record(z.string(), z.unknown()), media: z.record(z.string(), z.string()) })),
    // Creates the store's blog archive or blog post layout (as a draft) when its theme has none, so the editor can open it.
    ensureTemplate: oc
      .route({ method: "POST", path: "/admin/pages/templates/{key}" })
      .input(z.object({ key: z.enum(["blog", "blog-post"]) }))
      .output(z.object({ id: z.string().uuid(), created: z.boolean() })),
    create: oc
      .route({ method: "POST", path: "/admin/pages" })
      .input(
        z.object({
          title: z.string().min(1).max(200),
          slug: z.string().min(1),
          parentId: z.string().uuid().nullable().optional(),
          seo: PageSeo.optional(),
          description: z.string().optional(),
        }),
      )
      .output(PageItem),
    update: oc
      .route({ method: "PATCH", path: "/admin/pages/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          title: z.string().min(1).max(200).optional(),
          slug: z.string().optional(),
          parentId: z.string().uuid().nullable().optional(),
          seo: PageSeo.optional(),
          description: z.string().optional(),
        }),
      )
      .output(PageItem),
    saveDraft: oc
      .route({ method: "POST", path: "/admin/pages/{id}/draft" })
      .input(
        z.object({
          id: z.string().uuid(),
          blocks: z.array(z.unknown()),
        }),
      )
      .output(z.object({ versionId: z.string().uuid() })),
    publish: oc
      .route({ method: "POST", path: "/admin/pages/{id}/publish" })
      .input(
        z.object({
          id: z.string().uuid(),
          versionId: z.string().uuid().optional(),
        }),
      )
      .output(z.object({ success: z.boolean(), publishedVersionId: z.string().uuid() })),
    rollback: oc
      .route({ method: "POST", path: "/admin/pages/{id}/rollback" })
      .input(
        z.object({
          id: z.string().uuid(),
          targetVersionId: z.string().uuid(),
        }),
      )
      .output(z.object({ success: z.boolean(), publishedVersionId: z.string().uuid() })),
    delete: oc
      .route({ method: "DELETE", path: "/admin/pages/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    unpublish: oc
      .route({ method: "POST", path: "/admin/pages/{id}/unpublish" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    duplicate: oc
      .route({ method: "POST", path: "/admin/pages/{id}/duplicate" })
      .input(z.object({ id: z.string().uuid() }))
      .output(PageItem),
    /** Makes a homepage version (type `home_variant`) the live home page; the old one becomes a version. */
    activateHome: oc
      .route({ method: "POST", path: "/admin/pages/{id}/activate-home" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean(), id: z.string().uuid() })),
  },

  // Menus
  menus: {
    list: oc
      .route({ method: "GET", path: "/admin/menus" })
      .output(z.array(Menu)),
    get: oc
      .route({ method: "GET", path: "/admin/menus/{handle}" })
      .input(z.object({ handle: z.string() }))
      .output(MenuDetail),
    create: oc
      .route({ method: "POST", path: "/admin/menus" })
      .input(
        z.object({
          name: z.string().min(1),
          handle: z.string().min(1),
          kind: MenuKind.optional().default("navigation"),
          items: z.array(MenuItem).default([]),
        }),
      )
      .output(Menu),
    update: oc
      .route({ method: "PATCH", path: "/admin/menus/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          name: z.string().min(1).optional(),
          handle: z.string().min(1).optional(),
          kind: MenuKind.optional(),
          items: z.array(MenuItem).optional(),
        }),
      )
      .output(Menu),
    delete: oc
      .route({ method: "DELETE", path: "/admin/menus/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
  },

  // --- M5 Orders Admin ---
  orders: {
    list: oc
      .route({ method: "GET", path: "/admin/orders" })
      .input(
        z
          .object({
            view: z.enum(["all", "unfulfilled", "unpaid", "cod_to_confirm", "rto", "open", "closed", "archived"]).default("all"),
            search: z.string().optional(),
            status: z.string().optional(),
            paymentStatus: z.string().optional(),
            fulfillmentStatus: z.string().optional(),
            source: z.string().optional(),
            /** Sales channel: online, or POS / offline. */
            channel: z.enum(["online", "offline"]).optional(),
            /** B2B orders (placed from a sales order), or every other (retail) order. */
            orderType: z.enum(["retail", "b2b"]).optional(),
            tag: z.string().optional(),
            /** Cash-on-delivery orders only (payment status cod_*). */
            cod: z.boolean().optional(),
            /** ISO timestamps bounding placedAt (inclusive from, exclusive to). */
            placedFrom: z.string().optional(),
            placedTo: z.string().optional(),
            sort: z.enum(["placed_desc", "placed_asc", "total_desc", "total_asc", "number_desc", "number_asc"]).default("placed_desc"),
            limit: z.number().int().min(1).max(100).default(50),
            offset: z.number().int().min(0).default(0),
          })
          .optional(),
      )
      .output(
        z.object({
          items: z.array(
            z.object({
              id: z.string().uuid(),
              number: z.string(),
              customerEmail: z.string(),
              customerPhone: z.string(),
              /** Name the customer gave at checkout (from the shipping address); null when none was given. */
              customerName: z.string().nullable().optional(),
              status: z.string(),
              paymentStatus: z.string(),
              fulfillmentStatus: z.string(),
              grandTotal: z.number(),
              currency: z.string().optional(),
              baseGrandTotal: z.number().nullable().optional(),
              baseCurrency: z.string().nullable().optional(),
              placedAt: z.string(),
              shipsOn: z.string().nullable().optional(),
              itemsCount: z.number(),
              firstItemTitle: z.string().nullable().optional(),
              archivedAt: z.string().nullable().optional(),
              invoiceNumber: z.string().nullable().optional(),
              channel: z.enum(["online", "offline"]),
              /** Placed from a B2B sales order; every other order is retail. */
              isB2b: z.boolean(),
            }),
          ),
          total: z.number(),
        }),
      ),
    stats: oc
      .route({ method: "GET", path: "/admin/orders/stats" })
      .output(OrderStats),
    profit: oc
      .route({ method: "GET", path: "/admin/orders/{id}/profit" })
      .input(z.object({ id: z.string().uuid() }))
      .output(OrderProfit),
    /** Adds an internal adjustment (shipping cost, damage and claims, or other) where add is money in (a claim or refund) and subtract is money out (a cost). */
    addAdjustment: oc
      .route({ method: "POST", path: "/admin/orders/{id}/adjustments" })
      .input(z.object({ id: z.string().uuid(), type: z.enum(["shipping", "damage_claims", "other"]), direction: z.enum(["add", "subtract"]), amount: z.number().int().min(1).max(1_000_000_000), remarks: z.string().max(500).optional() }))
      .output(OrderProfit),
    removeAdjustment: oc
      .route({ method: "POST", path: "/admin/orders/{id}/adjustments/remove" })
      .input(z.object({ id: z.string().uuid(), adjustmentId: z.string().uuid() }))
      .output(OrderProfit),
    get: oc
      .route({ method: "GET", path: "/admin/orders/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(
        z.object({
          order: z.object({
            id: z.string().uuid(),
            number: z.string(),
            email: z.string(),
            phone: z.string(),
            status: z.string(),
            paymentStatus: z.string(),
            fulfillmentStatus: z.string(),
            subtotal: z.number(),
            discountTotal: z.number(),
            shippingTotal: z.number(),
            /** Packaging, handling or other named charges inside shippingTotal, shown as their own lines. */
            extraCharges: z.array(z.object({ label: z.string(), amount: z.number() })),
            taxTotal: z.number(),
            grandTotal: z.number(),
            currency: z.string().optional(),
            baseGrandTotal: z.number().nullable().optional(),
            baseCurrency: z.string().nullable().optional(),
            codFee: z.number(),
            shippingAddress: z.unknown(),
            billingAddress: z.unknown().nullable().optional(),
            placedAt: z.string(),
            shipsOn: z.string().nullable().optional(),
            preorderReleasedAt: z.string().nullable().optional(),
            cancelledAt: z.string().nullable().optional(),
            cancelReason: z.string().nullable().optional(),
            archivedAt: z.string().nullable().optional(),
            archivedBy: z.string().nullable().optional(),
            tags: z.array(z.string()).default([]),
            /** Where the sale happened: online (storefront, old website) or offline (POS, in person). */
            channel: z.enum(["online", "offline"]).default("online"),
          }),
          /** Why a manual discount was given (admin-created orders), or null. */
          manualDiscountReason: z.string().nullable().default(null),
          /** What each discount did to this order (ADR-045): copied at checkout, so it survives later edits to the discount. */
          discounts: z
            .array(
              z.object({
                code: z.string().nullable(),
                title: z.string(),
                discountClass: z.string(),
                type: z.string(),
                amount: z.number(),
                shippingAmount: z.number(),
              }),
            )
            .default([]),
          items: z.array(
            z.object({
              id: z.string().uuid(),
              imageUrl: z.string().nullable().optional(),
              productTitle: z.string(),
              variantTitle: z.string().nullable().optional(),
              sku: z.string().nullable().optional(),
              quantity: z.number(),
              unitPrice: z.number(),
              total: z.number(),
              fulfilledQty: z.number(),
              returnedQty: z.number(),
              shipsOn: z.string().nullable().optional(),
            }),
          ),
          fulfillments: z.array(
            z.object({
              id: z.string().uuid(),
              status: z.string(),
              carrier: z.string().nullable().optional(),
              awb: z.string().nullable().optional(),
              trackingUrl: z.string().nullable().optional(),
              shippedAt: z.string().nullable().optional(),
              deliveredAt: z.string().nullable().optional(),
            }),
          ),
          invoices: z.array(
            z.object({
              id: z.string().uuid(),
              number: z.string(),
              fy: z.string(),
              type: z.string(),
              issuedAt: z.string(),
              totals: z.unknown(),
              duplicateOf: z.string().nullable().optional(),
            }),
          ),
          events: z.array(
            z.object({
              id: z.string().uuid(),
              type: z.string(),
              message: z.string(),
              actorType: z.string(),
              actorName: z.string().nullable().optional(),
              createdAt: z.string(),
            }),
          ),
          notes: z.array(
            z.object({
              id: z.string().uuid(),
              body: z.string(),
              createdAt: z.string(),
            }),
          ),
        }),
      ),
    estimateDraft: oc
      .route({ method: "POST", path: "/admin/orders/draft/estimate" })
      .input(
        z.object({
          items: z.array(
            z.object({
              variantId: z.string().uuid(),
              quantity: z.number().int().min(1),
              unitPriceOverride: z.number().int().nonnegative().optional(),
            }),
          ),
          shippingAddress: z
            .object({
              state: z.string().optional(),
              pincode: z.string().optional(),
              city: z.string().optional(),
              country: z.string().max(2).optional(),
            })
            .optional(),
          manualDiscount: z
            .object({
              type: z.enum(["flat", "percent"]),
              value: z.number().nonnegative(),
            })
            .optional(),
          shippingOverride: z
            .object({
              amount: z.number().int().nonnegative(),
            })
            .optional(),
          shippingMethod: z.string().optional(),
          courierQuoteId: z.string().uuid().optional(),
          /** Cash on delivery: the store's fee is taxed with shipping. */
          cod: z.boolean().optional(),
        }),
      )
      .output(
        z.object({
          subtotal: z.number(),
          discountTotal: z.number(),
          shippingTotal: z.number(),
          availableShippingRates: z.array(
            z.object({
              method: z.string(),
              title: z.string(),
              amount: z.number(),
              estimatedDays: z.string().optional(),
            }),
          ),
          tax: z.object({
            isInterState: z.boolean(),
            cgst: z.number(),
            sgst: z.number(),
            igst: z.number(),
            totalTax: z.number(),
            /** Set for stores taxed by market rows rather than GST: one row per tax name. */
            lines: z.array(z.object({ name: z.string(), rateBps: z.number(), amount: z.number() })).optional(),
          }),
          grandTotal: z.number(),
        }),
      ),
    createDraft: oc
      .route({ method: "POST", path: "/admin/orders/draft" })
      .input(
        z.object({
          customerId: z.string().uuid().nullable().optional(),
          email: z.string().email(),
          phone: z.string().min(5),
          shippingAddress: z.record(z.string(), z.unknown()),
          billingAddress: z.record(z.string(), z.unknown()).optional(),
          items: z.array(
            z.object({
              variantId: z.string().uuid(),
              quantity: z.number().int().min(1),
              unitPriceOverride: z.number().int().nonnegative().optional(),
              unitPriceOverrideReason: z.string().optional(),
            }),
          ),
          manualDiscount: z
            .object({
              type: z.enum(["flat", "percent"]),
              value: z.number().nonnegative(),
              reason: z.string().min(1),
            })
            .optional(),
          shippingOverride: z
            .object({
              amount: z.number().int().nonnegative(),
              reason: z.string().min(1),
            })
            .optional(),
          shippingMethod: z.string().optional(),
          courierQuoteId: z.string().uuid().optional(),
          /** pending: email the customer a pay link; due: record that payment is owed and send nothing; paid; cod. */
          paymentOutcome: z.enum(["paid", "pending", "due", "cod"]).default("pending"),
          paymentReference: z.string().optional(),
          /** Online for an order moved from an old website, offline (POS) for a sale made in person. Defaults to offline. */
          channel: z.enum(["online", "offline"]).optional(),
          notes: z.string().optional(),
          tags: z.array(z.string()).optional(),
          quoteId: z.string().uuid().optional(),
          // Back-dating: a past order date (YYYY-MM-DD). The two switches below only apply with it.
          orderDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          deductStock: z.boolean().optional(),
          alreadyDelivered: z.boolean().optional(),
        }),
      )
      .output(
        z.object({
          orderId: z.string().uuid(),
          orderNumber: z.string(),
          status: z.string(),
          paymentStatus: z.string(),
          subtotal: z.number(),
          discountTotal: z.number(),
          shippingTotal: z.number(),
          taxTotal: z.number(),
          grandTotal: z.number(),
        }),
      ),
    /** Corrects where an order was sold (owner 2026-12-14); reports split on it. */
    setChannel: oc
      .route({ method: "POST", path: "/admin/orders/{id}/channel" })
      .input(z.object({ id: z.string().uuid(), channel: z.enum(["online", "offline"]) }))
      .output(z.object({ success: z.boolean() })),
    addNote: oc
      .route({ method: "POST", path: "/admin/orders/{id}/notes" })
      .input(
        z.object({
          id: z.string().uuid(),
          body: z.string().min(1),
        }),
      )
      .output(z.object({ success: z.boolean(), noteId: z.string().uuid() })),
    cancel: oc
      .route({ method: "POST", path: "/admin/orders/{id}/cancel" })
      .input(
        z.object({
          id: z.string().uuid(),
          reason: z.string().min(1),
        }),
      )
      .output(z.object({ success: z.boolean() })),
    refund: oc
      .route({ method: "POST", path: "/admin/orders/{id}/refund" })
      .input(
        z.object({
          id: z.string().uuid(),
          amount: z.number().int().min(1),
          reason: z.string().optional(),
          reasonCategory: z.enum(["customer_request", "damaged_or_wrong", "not_delivered", "order_cancelled", "return", "other"]).optional(),
        }),
      )
      .output(z.object({ success: z.boolean(), refundId: z.string().uuid(), status: z.enum(["pending", "processing", "succeeded", "failed", "cancelled"]) })),
    createFulfillment: oc
      .route({ method: "POST", path: "/admin/orders/{id}/fulfill" })
      .input(
        z.object({
          id: z.string().uuid(),
          locationId: z.string().uuid().optional(),
          carrier: z.string().optional(),
          awb: z.string().optional(),
          items: z
            .array(
              z.object({
                orderItemId: z.string().uuid(),
                quantity: z.number().int().min(1),
              }),
            )
            .optional(),
        }),
      )
      .output(z.object({ fulfillmentId: z.string().uuid(), status: z.string() })),
    createInvoice: oc
      .route({ method: "POST", path: "/admin/orders/{id}/invoice" })
      .input(
        z.object({
          id: z.string().uuid(),
        }),
      )
      .output(z.object({ invoiceId: z.string().uuid(), invoiceNumber: z.string() })),
    confirm: oc
      .route({ method: "POST", path: "/admin/orders/{id}/confirm" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    /** Money for an unpaid order arrived outside checkout (online or bank transfer); the reference is optional. */
    markPaid: oc
      .route({ method: "POST", path: "/admin/orders/{id}/mark-paid" })
      .input(z.object({ id: z.string().uuid(), method: z.enum(["online", "bank_transfer"]), reference: z.string().trim().max(120).optional() }))
      .output(z.object({ success: z.boolean() })),
    revertStatus: oc
      .route({ method: "POST", path: "/admin/orders/{id}/revert-status" })
      .input(z.object({ id: z.string().uuid(), to: z.enum(["unfulfilled", "in_progress", "fulfilled"]) }))
      .output(z.object({ success: z.boolean(), status: z.string() })),
    advance: oc
      .route({ method: "POST", path: "/admin/orders/{id}/advance" })
      .input(
        z.object({
          id: z.string().uuid(),
          to: z.enum(["shipped", "delivered"]),
          carrier: z.string().trim().max(80).optional(),
          awb: z.string().trim().max(80).optional(),
        }),
      )
      .output(z.object({ success: z.boolean(), status: z.string() })),
    ship: oc
      .route({ method: "POST", path: "/admin/orders/{id}/ship" })
      .input(
        z.object({
          id: z.string().uuid(),
          items: z.array(z.object({ orderItemId: z.string().uuid(), quantity: z.number().int().min(1) })).min(1),
          carrier: z.string().trim().max(80).optional(),
          awb: z.string().trim().max(80).optional(),
          trackingUrl: z.string().trim().url().max(500).optional(),
          notify: z.boolean().optional(),
        }),
      )
      .output(z.object({ fulfillmentId: z.string().uuid(), fullyShipped: z.boolean() })),
    archive: oc
      .route({ method: "POST", path: "/admin/orders/archive" })
      .input(
        z.object({
          ids: z.array(z.string().uuid()).min(1).max(100),
        }),
      )
      .output(
        z.object({
          results: z.array(
            z.object({
              id: z.string().uuid(),
              ok: z.boolean(),
              reason: z.string().optional(),
            }),
          ),
          successCount: z.number().int(),
          skippedCount: z.number().int(),
        }),
      ),
    unarchive: oc
      .route({ method: "POST", path: "/admin/orders/unarchive" })
      .input(
        z.object({
          ids: z.array(z.string().uuid()).min(1).max(100),
        }),
      )
      .output(
        z.object({
          results: z.array(
            z.object({
              id: z.string().uuid(),
              ok: z.boolean(),
              reason: z.string().optional(),
            }),
          ),
          successCount: z.number().int(),
          skippedCount: z.number().int(),
        }),
      ),
    delete: oc
      .route({ method: "POST", path: "/admin/orders/delete" })
      .input(
        z.object({
          ids: z.array(z.string().uuid()).min(1).max(100),
        }),
      )
      .output(
        z.object({
          results: z.array(
            z.object({
              id: z.string().uuid(),
              ok: z.boolean(),
              reason: z.string().optional(),
            }),
          ),
          successCount: z.number().int(),
          skippedCount: z.number().int(),
        }),
      ),
  },

  // --- Pre-orders (ORDERS-PREORDERS-PLAN §3.3) ---
  preorders: {
    list: oc
      .route({ method: "GET", path: "/admin/preorders" })
      .input(
        z
          .object({
            view: z.enum(["all", "waiting", "ready", "shipped", "cancelled"]).default("all"),
            search: z.string().optional(),
            page: z.number().int().min(1).default(1),
            pageSize: z.number().int().min(1).max(100).default(50),
            sort: z.enum(["ships_asc", "ships_desc", "placed_asc", "placed_desc"]).default("ships_asc"),
          })
          .optional(),
      )
      .output(
        z.object({
          items: z.array(PreorderListItem),
          total: z.number(),
          page: z.number(),
          pageSize: z.number(),
        }),
      ),
    stats: oc
      .route({ method: "GET", path: "/admin/preorders/stats" })
      .output(PreorderStats),
    changeShipDate: oc
      .route({ method: "POST", path: "/admin/preorders/change-ship-date" })
      .input(
        z.object({
          orderIds: z.array(z.string().uuid()).min(1),
          shipsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)"),
          reason: z.string().max(300).optional(),
        }),
      )
      .output(
        z.object({
          updatedCount: z.number(),
          skippedCount: z.number(),
        }),
      ),
    releaseNow: oc
      .route({ method: "POST", path: "/admin/preorders/release-now" })
      .input(
        z.object({
          id: z.string().uuid(),
        }),
      )
      .output(
        z.object({
          success: z.boolean(),
        }),
      ),
  },

  // --- Refunds (ADR-055) ---
  refunds: {
    approve: oc
      .route({ method: "POST", path: "/admin/refunds/{id}/approve" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    send: oc
      .route({ method: "POST", path: "/admin/refunds/{id}/send" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean(), status: z.enum(["pending", "processing", "succeeded", "failed", "cancelled"]) })),
    check: oc
      .route({ method: "POST", path: "/admin/refunds/{id}/check" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean(), status: z.enum(["pending", "processing", "succeeded", "failed", "cancelled"]) })),
    setReference: oc
      .route({ method: "POST", path: "/admin/refunds/{id}/reference" })
      .input(z.object({ id: z.string().uuid(), reference: z.string().trim().max(120) }))
      .output(z.object({ success: z.boolean() })),
    addNote: oc
      .route({ method: "POST", path: "/admin/refunds/{id}/notes" })
      .input(z.object({ id: z.string().uuid(), note: z.string().trim().min(1).max(500) }))
      .output(z.object({ success: z.boolean() })),
    resendEmail: oc
      .route({ method: "POST", path: "/admin/refunds/{id}/email" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    summary: oc.route({ method: "GET", path: "/admin/refund-summary" }).output(
      z.object({
        items: z.array(z.object({ currency: z.string(), status: z.string(), count: z.number().int(), total: z.number(), monthCount: z.number().int(), monthTotal: z.number() })),
      }),
    ),
    get: oc
      .route({ method: "GET", path: "/admin/refunds/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(
        z.object({
          id: z.string(),
          amount: z.number(),
          currency: z.string(),
          status: z.string(),
          method: z.string().nullable(),
          reference: z.string().nullable(),
          bankReference: z.string().nullable(),
          reason: z.string().nullable(),
          reasonCategory: z.string().nullable(),
          failureReason: z.string().nullable(),
          createdAt: z.string(),
          completedAt: z.string().nullable(),
          provider: z.string().nullable(),
          providerPaymentId: z.string().nullable(),
          providerRefundId: z.string().nullable(),
          canSendToGateway: z.boolean(),
          awaitingApproval: z.boolean(),
          canApprove: z.boolean(),
          order: z.object({
            id: z.string(),
            number: z.string(),
            email: z.string().nullable(),
            paymentStatus: z.string(),
            status: z.string(),
            paid: z.number(),
            refunded: z.number(),
            open: z.number(),
            left: z.number(),
          }),
          timeline: z.array(z.object({ at: z.string(), action: z.string(), by: z.string(), detail: z.string().nullable() })),
        }),
      ),
    markPaid: oc
      .route({ method: "POST", path: "/admin/refunds/{id}/paid" })
      .input(
        z.object({
          id: z.string().uuid(),
          method: z.enum(["upi", "bank_transfer", "cash", "other"]),
          reference: z.string().trim().max(120).optional(),
          paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        }),
      )
      .output(z.object({ success: z.boolean() })),
    resolve: oc
      .route({ method: "POST", path: "/admin/refunds/{id}/resolve" })
      .input(z.object({ id: z.string().uuid(), outcome: z.enum(["succeeded", "failed"]) }))
      .output(z.object({ success: z.boolean() })),
    cancel: oc
      .route({ method: "POST", path: "/admin/refunds/{id}/cancel" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    list: oc
      .route({ method: "GET", path: "/admin/refunds" })
      .input(
        z
          .object({
            status: z.enum(["pending", "processing", "succeeded", "failed", "cancelled"]).optional(),
            orderId: z.string().uuid().optional(),
            method: z.string().max(40).optional(),
            dateFrom: z.string().optional(),
            dateTo: z.string().optional(),
            search: z.string().trim().max(100).optional(),
            page: z.number().int().min(1).default(1),
            pageSize: z.number().int().min(1).max(100).default(50),
          })
          .optional(),
      )
      .output(
        z.object({
          items: z.array(
            z.object({
              id: z.string(),
              orderId: z.string(),
              orderNumber: z.string(),
              customerEmail: z.string().nullable(),
              amount: z.number(),
              currency: z.string(),
              status: z.string(),
              method: z.string().nullable(),
              reference: z.string().nullable(),
              reason: z.string().nullable(),
              provider: z.string().nullable(),
              initiatedBy: z.string(),
              awaitingApproval: z.boolean(),
              createdAt: z.string(),
              completedAt: z.string().nullable(),
              failureReason: z.string().nullable(),
              reasonCategory: z.string().nullable(),
              bankReference: z.string().nullable(),
            }),
          ),
          canApprove: z.boolean(),
          total: z.number().int(),
          page: z.number().int(),
          pageSize: z.number().int(),
        }),
      ),
  },

  // --- Returns (ORDERS-RETURNS-PLAN §3.4) ---
  returns: {
    stats: oc.route({ method: "GET", path: "/admin/returns/stats" }).output(AdminReturnStats),
    list: oc
      .route({ method: "GET", path: "/admin/returns" })
      .input(
        z
          .object({
            view: z.enum(["all", "needs_review", "approved", "received", "resolved", "rejected_closed", "archived"]).default("all"),
            search: z.string().optional(),
            resolution: z.enum(["refund", "replacement"]).optional(),
            dateFrom: z.string().optional(),
            dateTo: z.string().optional(),
            sort: z.enum(["created_desc", "created_asc", "amount_desc", "amount_asc"]).default("created_desc"),
            page: z.number().int().min(1).default(1),
            pageSize: z.number().int().min(1).max(100).default(50),
          })
          .optional(),
      )
      .output(
        z.object({
          items: z.array(AdminReturnListItem),
          total: z.number().int(),
          page: z.number().int(),
          pageSize: z.number().int(),
        }),
      ),
    get: oc
      .route({ method: "GET", path: "/admin/returns/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(AdminReturnDetail),
    act: oc
      .route({ method: "POST", path: "/admin/returns/{id}/act" })
      .input(
        z.object({
          id: z.string().uuid(),
          action: z.enum(["approve", "reject", "pick_up", "receive", "refund", "replace", "close"]),
          note: z.string().trim().max(500).optional(),
          resolution: z.enum(["refund", "replacement"]).optional(),
          decisionMessage: z.string().trim().max(1000).optional(),
          restock: z.boolean().optional(),
          refundAmount: z.number().int().min(1).optional(),
          refundMethod: z.enum(["upi", "bank_transfer", "cash", "original_payment_method", "other"]).optional(),
          refundReference: z.string().trim().max(100).optional(),
          refundPaid: z.boolean().optional(),
          exchangeNote: z.string().trim().max(500).optional(),
          exchangeOrderId: z.string().uuid().optional(),
        }),
      )
      .output(z.object({ success: z.boolean(), status: z.string() })),
    archive: oc
      .route({ method: "POST", path: "/admin/returns/{id}/archive" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    restore: oc
      .route({ method: "POST", path: "/admin/returns/{id}/restore" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    delete: oc
      .route({ method: "DELETE", path: "/admin/returns/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
  },

  // --- Return Settings (ORDERS-SETTINGS-PLAN §5) ---
  returnSettings: {
    get: oc.route({ method: "GET", path: "/admin/settings/returns" }).output(ReturnSettings),
    update: oc
      .route({ method: "PUT", path: "/admin/settings/returns" })
      .input(
        z.object({
          acceptReturns: z.boolean().optional(),
          allowExchanges: z.boolean().optional(),
          returnWindowDays: z.number().int().min(1).max(90).optional(),
          reasons: z
            .array(
              z.object({
                id: z.string(),
                label: z.string().trim().min(1).max(60),
                photoRequirement: z.enum(["required", "optional", "not_asked"]),
              }),
            )
            .max(12)
            .optional(),
          instructions: z.string().max(1000).optional(),
          policyText: z.string().max(1000).optional(),
        }),
      )
      .output(ReturnSettings),
  },

  // --- Customers Admin (Phase 1) ---
  customers: {
    list: oc
      .route({ method: "GET", path: "/admin/customers" })
      .input(
        z
          .object({
            search: z.string().optional(),
            tag: z.string().optional(),
            /** Customers with more than one order. */
            repeat: z.boolean().optional(),
            /** Tab: every customer, accounts only (not guests), guests only, blocked only. */
            view: z.enum(["all", "accounts", "guests", "blocked"]).default("all"),
            /** Marketing consent state (the Phase 0 single record, not the legacy boolean). */
            marketingState: z.enum(["subscribed", "unsubscribed", "not_subscribed", "invalid"]).optional(),
            /** Kept for compatibility with the pre-Phase-1 page (accepts marketing yes/no). */
            acceptsMarketing: z.boolean().optional(),
            /** State code of the customer's default address. */
            location: z.string().optional(),
            /** Only customers in this segment (Customers Phase 2 integration). */
            segmentId: z.string().uuid().optional(),
            createdFrom: z.string().optional(),
            createdTo: z.string().optional(),
            sort: z.enum(["created_desc", "created_asc", "name_asc", "name_desc", "spent_desc", "spent_asc", "orders_desc", "orders_asc"]).default("created_desc"),
            limit: z.number().int().min(1).max(100).default(50),
            offset: z.number().int().min(0).default(0),
          })
          .optional(),
      )
      .output(
        z.object({
          items: z.array(
            z.object({
              id: z.string().uuid(),
              name: z.string(),
              email: z.string(),
              phone: z.string().nullable(),
              isGuest: z.boolean(),
              /** The trade company this customer buys for (B2B), or null. */
              b2bCompany: z.object({ id: z.string().uuid(), name: z.string() }).nullable(),
              status: z.string(),
              ordersCount: z.number(),
              totalSpent: z.number(),
              lastOrderAt: z.string().nullable(),
              marketingState: z.string(),
              marketingUpdatedAt: z.string().nullable(),
              tags: z.array(z.string()),
              createdAt: z.string(),
            }),
          ),
          total: z.number(),
        }),
      ),
    /** Counts for the list page's stat strip; every value comes from the Phase 0 metrics fragment. */
    stats: oc
      .route({ method: "GET", path: "/admin/customers/stats" })
      .output(
        z.object({
          total: z.number(),
          newThisMonth: z.number(),
          repeat: z.number(),
          subscribers: z.number(),
          totalSpend: z.number(),
          averageOrderValue: z.number(),
        }),
      ),
    /** Store-wide filter options: every distinct tag and every default-address state, not just those on the current page. */
    tags: oc
      .route({ method: "GET", path: "/admin/customers/tags" })
      .output(z.object({ tags: z.array(z.string()), locationStates: z.array(z.string()) })),
    get: oc
      .route({ method: "GET", path: "/admin/customers/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(
        z.object({
          customer: z.object({
            id: z.string().uuid(),
            name: z.string(),
            email: z.string(),
            phone: z.string().nullable(),
            emailVerified: z.boolean(),
            isGuest: z.boolean(),
            b2bCompany: z.object({ id: z.string().uuid(), name: z.string() }).nullable(),
            status: z.string(),
            ordersCount: z.number(),
            totalSpent: z.number(),
            averageOrderValue: z.number(),
            firstOrderAt: z.string().nullable(),
            lastOrderAt: z.string().nullable(),
            returnsCount: z.number(),
            marketingState: z.string(),
            marketingSource: z.string().nullable(),
            marketingUpdatedAt: z.string().nullable(),
            tags: z.array(z.string()),
            createdAt: z.string(),
          }),
          addresses: z.array(
            z.object({
              id: z.string().uuid(),
              name: z.string(),
              phone: z.string(),
              line1: z.string(),
              line2: z.string().nullable().optional(),
              city: z.string(),
              stateCode: z.string(),
              pincode: z.string(),
              country: z.string(),
              type: z.string(),
              isDefault: z.boolean(),
            }),
          ),
          consentHistory: z.array(
            z.object({
              id: z.string().uuid(),
              channel: z.string(),
              state: z.string(),
              source: z.string(),
              actorType: z.string(),
              at: z.string(),
            }),
          ),
          recentOrders: z.array(
            z.object({
              id: z.string().uuid(),
              number: z.string(),
              status: z.string(),
              paymentStatus: z.string(),
              fulfillmentStatus: z.string(),
              grandTotal: z.number(),
              placedAt: z.string(),
            }),
          ),
        }),
      ),
    update: oc
      .route({ method: "PATCH", path: "/admin/customers/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          name: z.string().optional(),
          /** Editable only for a guest or an unverified account; a change clears email verification. */
          email: z.string().email().optional(),
          phone: z.string().nullable().optional(),
        }),
      )
      .output(
        z.object({
          id: z.string().uuid(),
          name: z.string(),
          email: z.string(),
          phone: z.string().nullable(),
          emailVerified: z.boolean(),
        }),
      ),
    orders: oc
      .route({ method: "GET", path: "/admin/customers/{id}/orders" })
      .input(
        z.object({
          id: z.string().uuid(),
          status: z.string().optional(),
          limit: z.number().int().min(1).max(100).default(20),
          offset: z.number().int().min(0).default(0),
        }),
      )
      .output(
        z.object({
          items: z.array(
            z.object({
              id: z.string().uuid(),
              number: z.string(),
              status: z.string(),
              paymentStatus: z.string(),
              fulfillmentStatus: z.string(),
              grandTotal: z.number(),
              placedAt: z.string(),
            }),
          ),
          total: z.number(),
        }),
      ),
    activity: oc
      .route({ method: "GET", path: "/admin/customers/{id}/activity" })
      .input(
        z.object({
          id: z.string().uuid(),
          limit: z.number().int().min(1).max(200).default(50),
        }),
      )
      .output(
        z.object({
          items: z.array(
            z.object({
              kind: z.enum(["order", "return", "quote", "review", "abandoned_cart", "consent"]),
              at: z.string(),
              title: z.string(),
              detail: z.string().nullable(),
              ref: z.string().nullable(),
            }),
          ),
        }),
      ),
    consentSet: oc
      .route({ method: "POST", path: "/admin/customers/{id}/consent" })
      .input(z.object({ id: z.string().uuid(), state: z.enum(["subscribed", "unsubscribed", "not_subscribed", "invalid"]) }))
      .output(z.object({ id: z.string().uuid(), marketingState: z.string(), acceptsMarketing: z.boolean() })),
    addresses: {
      add: oc
        .route({ method: "POST", path: "/admin/customers/{id}/addresses" })
        .input(
          z.object({
            id: z.string().uuid(),
            address: z.object({
              name: z.string().min(1),
              phone: z.string().min(1),
              line1: z.string().min(1),
              line2: z.string().optional(),
              city: z.string().min(1),
              stateCode: z.string(),
              pincode: z.string(),
              country: z.string().length(2).optional(),
              type: z.enum(["home", "work", "other"]).default("home"),
              isDefault: z.boolean().default(false),
            }),
          }),
        )
        .output(z.object({ id: z.string().uuid() })),
      update: oc
        .route({ method: "PATCH", path: "/admin/customers/{id}/addresses/{addressId}" })
        .input(
          z.object({
            id: z.string().uuid(),
            addressId: z.string().uuid(),
            address: z.object({
              name: z.string().min(1),
              phone: z.string().min(1),
              line1: z.string().min(1),
              line2: z.string().optional(),
              city: z.string().min(1),
              stateCode: z.string(),
              pincode: z.string(),
              country: z.string().length(2).optional(),
              type: z.enum(["home", "work", "other"]).default("home"),
              isDefault: z.boolean().optional(),
            }),
          }),
        )
        .output(z.object({ success: z.boolean() })),
      delete: oc
        .route({ method: "DELETE", path: "/admin/customers/{id}/addresses/{addressId}" })
        .input(z.object({ id: z.string().uuid(), addressId: z.string().uuid() }))
        .output(z.object({ success: z.boolean() })),
    },
    notes: {
      list: oc
        .route({ method: "GET", path: "/admin/customers/{id}/notes" })
        .input(z.object({ id: z.string().uuid() }))
        .output(
          z.object({
            items: z.array(
              z.object({
                id: z.string().uuid(),
                customerId: z.string().uuid(),
                body: z.string(),
                authorId: z.string().uuid().nullable(),
                authorName: z.string().nullable(),
                createdAt: z.string(),
              }),
            ),
          }),
        ),
      add: oc
        .route({ method: "POST", path: "/admin/customers/{id}/notes" })
        .input(z.object({ id: z.string().uuid(), body: z.string().trim().min(1).max(1000) }))
        .output(z.object({ id: z.string().uuid(), createdAt: z.string() })),
      delete: oc
        .route({ method: "DELETE", path: "/admin/customers/notes/{noteId}" })
        .input(z.object({ noteId: z.string().uuid() }))
        .output(z.object({ success: z.boolean() })),
    },
    create: oc
      .route({ method: "POST", path: "/admin/customers" })
      .input(
        z.object({
          name: z.string().min(1),
          email: z.string().email(),
          phone: z.string().optional(),
          tags: z.array(z.string()).optional(),
          note: z.string().optional(),
          address: z
            .object({
              line1: z.string().min(1),
              line2: z.string().optional(),
              city: z.string().min(1),
              stateCode: z.string(),
              pincode: z.string(),
              country: z.string().length(2).optional(),
              phone: z.string().optional(),
              name: z.string().optional(),
            })
            .optional(),
        }),
      )
      .output(
        z.object({
          customer: z.object({
            id: z.string().uuid(),
            name: z.string(),
            email: z.string(),
            phone: z.string().nullable(),
            tags: z.array(z.string()),
            note: z.string().nullable().optional(),
          }),
          addressId: z.string().uuid().optional(),
        }),
      ),
    setStatus: oc
      .route({ method: "POST", path: "/admin/customers/{id}/status" })
      .input(z.object({ id: z.string().uuid(), status: z.enum(["active", "blocked"]) }))
      .output(z.object({ id: z.string().uuid(), status: z.string() })),
    setTags: oc
      .route({ method: "PUT", path: "/admin/customers/{id}/tags" })
      .input(z.object({ id: z.string().uuid(), tags: z.array(z.string()).max(30) }))
      .output(z.object({ id: z.string().uuid(), tags: z.array(z.string()) })),
    /** Dry run for the CSV import: counts and row issues without writing anything. */
    importPreview: oc
      .route({ method: "POST", path: "/admin/customers/import/preview" })
      .input(
        z.object({
          rows: z
            .array(
              z.object({
                name: z.string().optional(),
                email: z.string(),
                phone: z.string().optional(),
                tags: z.array(z.string()).optional(),
                marketingConsent: z.string().optional(),
              }),
            )
            .max(10_000),
        }),
      )
      .output(
        z.object({
          total: z.number(),
          created: z.number(),
          updated: z.number(),
          duplicatesInFile: z.number(),
          subscribeCount: z.number(),
          invalid: z.array(z.object({ row: z.number(), email: z.string(), error: z.string() })),
        }),
      ),
    /** Commits the import; files over 500 rows are queued and the response says so. */
    importCommit: oc
      .route({ method: "POST", path: "/admin/customers/import/commit" })
      .input(
        z.object({
          rows: z
            .array(
              z.object({
                name: z.string().optional(),
                email: z.string(),
                phone: z.string().optional(),
                tags: z.array(z.string()).optional(),
                marketingConsent: z.string().optional(),
              }),
            )
            .max(10_000),
        }),
      )
      .output(
        z.union([
          z.object({ queued: z.literal(true), total: z.number() }),
          z.object({
            queued: z.literal(false).optional(),
            created: z.number(),
            updated: z.number(),
            skipped: z.number(),
            errors: z.array(z.object({ row: z.number(), email: z.string(), error: z.string() })),
          }),
        ]),
      ),
    /**
     * Deletes a customer: hard delete without orders, anonymise with orders
     * (identity replaced, sessions destroyed, orders kept for accounts and tax).
     */
    delete: oc
      .route({ method: "DELETE", path: "/admin/customers/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ id: z.string().uuid(), mode: z.enum(["deleted", "anonymised"]) })),
  },

  // --- Customers Segments (Phase 2) ---
  segments: {
    list: oc
      .route({ method: "GET", path: "/admin/segments" })
      .input(
        z
          .object({
            kind: z.enum(["manual", "automatic"]).optional(),
            limit: z.number().int().min(1).max(100).default(100),
            offset: z.number().int().min(0).default(0),
          })
          .optional(),
      )
      .output(
        z.object({
          items: z.array(SegmentSummary),
          total: z.number(),
        }),
      ),
    get: oc
      .route({ method: "GET", path: "/admin/segments/detail" })
      .input(z.object({ id: z.string().uuid() }))
      .output(SegmentDetail),
    create: oc
      .route({ method: "POST", path: "/admin/segments" })
      .input(SegmentCreateInput)
      .output(SegmentDetail),
    update: oc
      .route({ method: "PATCH", path: "/admin/segments/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          name: z.string().optional(),
          description: z.string().nullable().optional(),
          rules: SegmentRulesInput.optional(),
        }),
      )
      .output(SegmentDetail),
    delete: oc
      .route({ method: "DELETE", path: "/admin/segments/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    preview: oc
      .route({ method: "POST", path: "/admin/segments/preview" })
      .input(z.object({ rules: SegmentRulesInput }))
      .output(
        z.object({
          count: z.number(),
          sample: z.array(z.object({ id: z.string().uuid(), name: z.string(), email: z.string() })),
        }),
      ),
    members: {
      list: oc
        .route({ method: "GET", path: "/admin/segments/{id}/members" })
        .input(
          z.object({
            id: z.string().uuid(),
            search: z.string().optional(),
            sort: z.enum(["created_desc", "name_asc", "name_desc", "spent_desc", "orders_desc"]).default("created_desc"),
            limit: z.number().int().min(1).max(100).default(50),
            offset: z.number().int().min(0).default(0),
          }),
        )
        .output(
          z.object({
            items: z.array(
              z.object({
                id: z.string().uuid(),
                name: z.string(),
                email: z.string(),
                phone: z.string().nullable(),
                isGuest: z.boolean(),
                ordersCount: z.number(),
                totalSpent: z.number(),
                lastOrderAt: z.string().nullable(),
                marketingState: z.string(),
                tags: z.array(z.string()),
              }),
            ),
            total: z.number(),
          }),
        ),
      add: oc
        .route({ method: "POST", path: "/admin/segments/{id}/members" })
        .input(
          z.object({
            id: z.string().uuid(),
            customerIds: z.array(z.string().uuid()).max(5000).optional(),
            emails: z.array(z.string()).max(5000).optional(),
          }),
        )
        .output(
          z.object({
            added: z.number(),
            alreadyIn: z.number(),
            notFound: z.array(z.string()),
          }),
        ),
      remove: oc
        .route({ method: "POST", path: "/admin/segments/{id}/members/remove" })
        .input(z.object({ id: z.string().uuid(), customerIds: z.array(z.string().uuid()).max(5000) }))
        .output(z.object({ removed: z.number() })),
    },
    refreshCount: oc
      .route({ method: "POST", path: "/admin/segments/{id}/refresh" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ memberCount: z.number(), countedAt: z.string() })),
    forCustomer: oc
      .route({ method: "GET", path: "/admin/segments/for-customer/{customerId}" })
      .input(z.object({ customerId: z.string().uuid() }))
      .output(
        z.object({
          manual: z.array(z.object({ id: z.string().uuid(), name: z.string() })),
          automatic: z.array(z.object({ id: z.string().uuid(), name: z.string() })),
        }),
      ),
    presets: {
      create: oc
        .route({ method: "POST", path: "/admin/segments/presets" })
        .output(z.object({ created: z.number(), skipped: z.number() })),
    },
    activity: oc
      .route({ method: "GET", path: "/admin/segments/{id}/activity" })
      .input(z.object({ id: z.string().uuid(), limit: z.number().int().min(1).max(200).default(50) }))
      .output(
        z.object({
          items: z.array(
            z.object({
              id: z.string().uuid(),
              action: z.string(),
              actorType: z.string(),
              actorId: z.string().nullable(),
              diff: z.record(z.string(), z.unknown()),
              at: z.string(),
            }),
          ),
        }),
      ),
  },

  // --- M5 Discounts Admin ---
  discounts: {
    list: oc
      .route({ method: "GET", path: "/admin/discounts" })
      .input(
        z
          .object({
            search: z.string().optional(),
            status: z.string().optional(),
            type: z.enum(["percent", "fixed", "free_shipping", "buy_x_get_y", "bundle"]).optional(),
            sort: z.enum(["created_desc", "created_asc", "title_asc", "title_desc", "used_desc", "used_asc"]).default("created_desc"),
            limit: z.number().int().min(1).max(100).default(50),
            offset: z.number().int().min(0).default(0),
          })
          .optional(),
      )
      .output(
        z.object({
          items: z.array(
            z.object({
              id: z.string().uuid(),
              code: z.string().nullable(),
              title: z.string(),
              type: z.string(),
              value: z.number(),
              /** What it applies to: the whole order, or chosen products / collections. */
              appliesTo: DiscountAppliesTo.default({ type: "all" }),
              /** For a discount with levels: what they count and the biggest value among them. */
              levels: z.object({ by: z.enum(["quantity", "subtotal"]), top: z.number() }).nullable().default(null),
              /** Redeemed through a generated list of single-use codes. */
              usesCodeList: z.boolean().default(false),
              usageLimit: z.number().nullable(),
              usedCount: z.number(),
              status: z.string(),
              combinable: z.boolean(),
              startsAt: z.string().nullable().optional(),
              endsAt: z.string().nullable().optional(),
              createdAt: z.string(),
            }),
          ),
          total: z.number(),
        }),
      ),
    create: oc
      .route({ method: "POST", path: "/admin/discounts" })
      .input(
        z.object({
          code: z.string().min(1).optional(),
          title: z.string().min(1),
          type: z.enum(["percent", "fixed", "free_shipping", "buy_x_get_y", "bundle"]),
          value: z.number().int().min(0),
          appliesTo: DiscountAppliesTo.optional(),
          rules: DiscountRules.optional(),
          /** Who it is for. Anything but everyone needs a code (or a code list). */
          customerEligibility: DiscountEligibility.optional(),
          /** Redeem through a generated list of single-use codes instead of one code. Set when it is created. */
          usesCodeList: z.boolean().optional(),
          minSubtotal: z.number().int().min(0).optional(),
          usageLimit: z.number().int().min(1).optional(),
          perCustomerLimit: z.number().int().min(1).optional(),
          combinable: z.boolean().default(false),
          showOnStorefront: z.boolean().default(false),
          startsAt: z.string().optional(),
          endsAt: z.string().optional(),
        }),
      )
      .output(
        z.object({
          id: z.string().uuid(),
          code: z.string().nullable(),
          title: z.string(),
          type: z.string(),
          value: z.number(),
          status: z.string(),
        }),
      ),
    get: oc
      .route({ method: "GET", path: "/admin/discounts/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(
        z.object({
          id: z.string().uuid(),
          code: z.string().nullable(),
          title: z.string(),
          type: z.string(),
          value: z.number(),
          appliesTo: DiscountAppliesTo.default({ type: "all" }),
          /** Names of the chosen products or collections, for showing them on the edit screen. */
          appliesToItems: z.array(z.object({ id: z.string().uuid(), title: z.string() })).default([]),
          rules: DiscountRules.default({}),
          customerEligibility: DiscountEligibility.default({ type: "all" }),
          /** Names of the customers a "chosen customers" discount is for. */
          eligibleCustomers: z.array(z.object({ id: z.string().uuid(), name: z.string(), email: z.string() })).default([]),
          usesCodeList: z.boolean().default(false),
          minSubtotal: z.number(),
          usageLimit: z.number().nullable(),
          perCustomerLimit: z.number().nullable(),
          usedCount: z.number(),
          combinable: z.boolean(),
          showOnStorefront: z.boolean(),
          startsAt: z.string().nullable(),
          endsAt: z.string().nullable(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
    update: oc
      .route({ method: "PATCH", path: "/admin/discounts/{id}" })
      .input(
        z.object({
          id: z.string().uuid(),
          title: z.string().min(1).optional(),
          code: z.string().min(1).nullable().optional(),
          type: z.enum(["percent", "fixed", "free_shipping", "buy_x_get_y", "bundle"]).optional(),
          value: z.number().int().min(0).optional(),
          appliesTo: DiscountAppliesTo.optional(),
          rules: DiscountRules.optional(),
          customerEligibility: DiscountEligibility.optional(),
          minSubtotal: z.number().int().min(0).optional(),
          perCustomerLimit: z.number().int().min(1).nullable().optional(),
          combinable: z.boolean().optional(),
          showOnStorefront: z.boolean().optional(),
          startsAt: z.string().nullable().optional(),
          endsAt: z.string().nullable().optional(),
          status: z.enum(["active", "scheduled", "expired", "disabled", "archived"]).optional(),
          usageLimit: z.number().int().min(1).nullable().optional(),
        }),
      )
      .output(
        z.object({
          id: z.string().uuid(),
          status: z.string(),
        }),
      ),
    delete: oc
      .route({ method: "DELETE", path: "/admin/discounts/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      // `archived` is true when the discount had been used, so it was archived instead (order history keeps pointing at it).
      .output(z.object({ success: z.boolean(), archived: z.boolean().optional() })),
    /** How a discount has performed: uses, what it gave away, what those orders were worth, by day. */
    stats: oc
      .route({ method: "GET", path: "/admin/discounts/{id}/stats" })
      .input(z.object({ id: z.string().uuid(), days: z.number().int().min(1).max(365).default(30) }))
      .output(
        z.object({
          /** Orders (not cancelled) that used the discount. */
          uses: z.number(),
          customers: z.number(),
          /** In the store's own currency: orders in another market's currency are counted in `otherCurrencyUses` only. */
          totalGivenAway: z.number(),
          revenue: z.number(),
          averageOrderValue: z.number(),
          otherCurrencyUses: z.number(),
          byDay: z.array(z.object({ date: z.string(), uses: z.number(), amount: z.number() })),
        }),
      ),
    /** The generated single-use codes of a discount made for a list of codes. */
    codes: {
      generate: oc
        .route({ method: "POST", path: "/admin/discounts/{id}/codes" })
        .input(
          z.object({
            id: z.string().uuid(),
            count: z.number().int().min(1).max(5000),
            prefix: z.string().max(12).optional(),
            length: z.number().int().min(6).max(16).optional(),
          }),
        )
        .output(z.object({ created: z.number() })),
      list: oc
        .route({ method: "GET", path: "/admin/discounts/{id}/codes" })
        .input(
          z.object({
            id: z.string().uuid(),
            filter: z.enum(["all", "used", "unused"]).default("all"),
            search: z.string().optional(),
            limit: z.number().int().min(1).max(5000).default(100),
            offset: z.number().int().min(0).default(0),
          }),
        )
        .output(
          z.object({
            items: z.array(z.object({ id: z.string().uuid(), code: z.string(), usedAt: z.string().nullable() })),
            /** Codes matching the filter. */
            total: z.number(),
            /** All codes of the discount, and how many are used. */
            codeCount: z.number(),
            usedCount: z.number(),
          }),
        ),
    },
  },

  // --- M7 Shipping Settings Admin ---
  shipping: {
    get: oc
      .route({ method: "GET", path: "/admin/settings/shipping" })
      .output(ShippingSettings),
    update: oc
      .route({ method: "PUT", path: "/admin/settings/shipping" })
      .input(UpdateShippingInput)
      .output(
        z.object({
          success: z.boolean(),
          message: z.string(),
        }),
      ),
    saveZones: oc
      .route({ method: "PUT", path: "/admin/settings/shipping/zones" })
      .input(SaveShippingZonesInput)
      .output(z.object({ success: z.boolean(), message: z.string() })),
    preview: oc
      .route({ method: "POST", path: "/admin/settings/shipping/preview" })
      .input(ShippingPreviewInput)
      .output(ShippingPreviewResult),
  },

  // --- Storefront mode: live / coming soon / maintenance / password ---
  storefront: {
    getStatus: oc
      .route({ method: "GET", path: "/admin/storefront/status" })
      .output(StorefrontStatus),
    updateStatus: oc
      .route({ method: "PATCH", path: "/admin/storefront/status" })
      .input(
        z.object({
          mode: z.enum(["live", "coming_soon", "maintenance", "password"]).optional(),
          headline: z.string().trim().max(120).nullable().optional(),
          collectEmails: z.boolean().optional(),
          showCountdown: z.boolean().optional(),
          launchAt: z.string().datetime().nullable().optional(),
          password: z.string().min(6).max(128).nullable().optional(),
          backgroundMediaId: z.string().uuid().nullable().optional(),
          hideFromSearchEngines: z.boolean().optional(),
        }),
      )
      .output(StorefrontStatus),
    scheduleMaintenance: oc
      .route({ method: "POST", path: "/admin/storefront/maintenance/schedule" })
      .input(
        z.object({
          startsAt: z.string().datetime(),
          endsAt: z.string().datetime(),
          allowStaffPreview: z.boolean().default(true),
        }),
      )
      .output(StorefrontStatus),
    cancelScheduledMaintenance: oc
      .route({ method: "POST", path: "/admin/storefront/maintenance/cancel-schedule" })
      .input(z.object({}).optional())
      .output(StorefrontStatus),
    endMaintenance: oc
      .route({ method: "POST", path: "/admin/storefront/maintenance/end" })
      .input(z.object({}).optional())
      .output(StorefrontStatus),
    listTransitions: oc
      .route({ method: "GET", path: "/admin/storefront/transitions" })
      .input(
        z.object({
          limit: z.number().int().min(1).max(100).default(20),
          offset: z.number().int().min(0).default(0),
        }).optional(),
      )
      .output(
        z.object({
          items: z.array(StoreStatusTransitionItem),
          total: z.number(),
        }),
      ),
  },

  // --- Opt-in "Settings update available" prompt (owner decision 2026-10-05, ADR-011 rollout) ---
  settingsUpdate: {
    get: oc
      .route({ method: "GET", path: "/admin/settings-update" })
      .output(SettingsUpdateView),
    apply: oc
      .route({ method: "POST", path: "/admin/settings-update/apply" })
      .output(SettingsUpdateView),
  },

  // --- Storage usage visibility (PLAN §10.2 / Settings Phase 8) ---
  storageUsage: {
    get: oc
      .route({ method: "GET", path: "/admin/storage/usage" })
      .output(StorageUsageView),
  },

  // --- SEO health: what search engines and AI assistants can and cannot see (docs/SEO-GEO-AEO-PLAN.md Phase 2) ---
  seo: {
    health: oc
      .route({ method: "GET", path: "/admin/seo/health" })
      .output(SeoHealthView),
    links: oc
      .route({ method: "GET", path: "/admin/seo/links" })
      .output(LinkHealthView),
  },

  // --- Store redirects (ADR-051): old addresses that keep working ---
  redirects: {
    list: oc
      .route({ method: "GET", path: "/admin/redirects" })
      .input(z.object({ search: z.string().max(200).optional(), page: z.number().int().min(1).optional(), pageSize: z.number().int().min(1).max(100).optional() }).optional())
      .output(z.object({ items: z.array(RedirectView), total: z.number().int(), limit: z.number().int() })),
    create: oc
      .route({ method: "POST", path: "/admin/redirects" })
      .input(z.object({ from: z.string().min(1).max(600), to: z.string().min(1).max(2000), status: z.number().int().optional() }))
      .output(RedirectView),
    update: oc
      .route({ method: "PATCH", path: "/admin/redirects/{id}" })
      .input(z.object({ id: z.string().uuid(), from: z.string().min(1).max(600).optional(), to: z.string().min(1).max(2000).optional(), status: z.number().int().optional() }))
      .output(RedirectView),
    delete: oc
      .route({ method: "DELETE", path: "/admin/redirects/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.literal(true) })),
    import: oc
      .route({ method: "POST", path: "/admin/redirects/import" })
      .input(z.object({ rows: z.array(RedirectImportRow).min(1).max(500) }))
      .output(RedirectImportResult),
  },

  // --- M8 Onboarding Setup Checklist (PLAN §5.2, §8) ---
  onboarding: {
    get: oc
      .route({ method: "GET", path: "/admin/onboarding" })
      .output(
        z.object({
          steps: z.record(z.string(), z.boolean()),
          completedCount: z.number(),
          totalCount: z.number(),
          dismissed: z.boolean(),
          allCompleted: z.boolean(),
        }),
      ),
    dismiss: oc
      .route({ method: "POST", path: "/admin/onboarding/dismiss" })
      .output(z.object({ success: z.boolean() })),
  },

  // --- M8 Merchant Billing & Subscriptions (PLAN §5.1, §6.4, ADR-014) ---
  billing: {
    getSubscription: oc
      .route({ method: "GET", path: "/admin/billing/subscription" })
      .output(
        z.object({
          subscription: z
            .object({
              id: z.string().uuid(),
              status: z.string(),
              interval: z.string(),
              currentPeriodStart: z.string().nullable().optional(),
              currentPeriodEnd: z.string().nullable().optional(),
            })
            .nullable(),
          plan: z
            .object({
              id: z.string().uuid(),
              code: z.string(),
              name: z.string(),
              priceMonthlyPaise: z.number(),
              priceYearlyPaise: z.number(),
              currency: z.string(),
            })
            .nullable(),
          invoices: z.array(
            z.object({
              id: z.string().uuid(),
              number: z.string(),
              amountPaise: z.number(),
              taxPaise: z.number(),
              status: z.string(),
              issuedAt: z.string(),
              paidAt: z.string().nullable().optional(),
            }),
          ),
          isTrial: z.boolean(),
          daysLeftInTrial: z.number(),
        }),
      ),
  },

  // A merchant closes their own store (ADR-075). Owner only for close and reactivate.
  storeClosure: {
    get: oc.route({ method: "GET", path: "/admin/store-closure" }).output(
      z.object({
        storeName: z.string(),
        closure: z.object({ closedAt: z.string(), retainUntil: z.string() }).nullable(),
        isOwner: z.boolean(),
        blockers: z.array(z.object({ kind: z.enum(["failed_charge", "unpaid_invoice", "payment_processing"]), description: z.string(), amountMinor: z.number().nullable(), currency: z.string() })),
        warnings: z.object({ openOrders: z.number().int(), unpaidRefunds: z.number().int(), shipmentsInProgress: z.number().int() }),
        needsPlan: z.boolean(),
        hasPassword: z.boolean(),
        retentionDays: z.number().int(),
      }),
    ),
    close: oc
      .route({ method: "POST", path: "/admin/store-closure" })
      .input(
        z.object({
          confirmName: z.string().min(1).max(200),
          password: z.string().min(1).max(128),
          reasonCode: z.enum(["not_selling", "moving_platform", "too_expensive", "missing_features", "temporary_break", "other"]),
          reason: z.string().max(1000).optional(),
        }),
      )
      .output(z.object({ closedAt: z.string(), retainUntil: z.string() })),
    reactivate: oc.route({ method: "POST", path: "/admin/store-closure/reactivate" }).output(z.object({ status: z.string() })),
  },

  // GSTIN and FSSAI for stores in India (ADR-077).
  compliance: complianceAdminContract,
  marketplace: marketplaceAdminContract,

  planAndBilling: {
    get: oc
      .route({ method: "GET", path: "/admin/plan-and-billing" })
      .output(PlanAndBillingView),
    availablePlans: oc
      .route({ method: "GET", path: "/admin/plan-and-billing/plans" })
      .output(z.array(AvailablePlanSummary)),
    compare: oc
      .route({ method: "GET", path: "/admin/plan-and-billing/compare" })
      .output(
        z.object({
          plans: z.array(z.object({ code: z.string(), name: z.string() })),
          groups: z.array(PublicPlanCompareGroup),
        }),
      ),
    requestChange: oc
      .route({ method: "POST", path: "/admin/plan-and-billing/request-change" })
      .input(RequestPlanChangeInput)
      .output(
        z.object({
          id: z.string().uuid(),
          status: z.literal("open"),
          message: z.string(),
        }),
      ),
    subscribe: oc
      .route({ method: "POST", path: "/admin/plan-and-billing/subscribe" })
      .input(
        z.object({
          planCode: z.string().min(1).max(40),
          interval: z.enum(["monthly", "yearly"]),
          /** Cashfree needs a phone number for the payment mandate; used for this payment only. */
          phone: z.string().max(20).optional(),
          /** Where Cashfree returns the owner after authorising (platform domains and localhost only; others are ignored). */
          returnUrl: z.string().max(300).optional(),
        }),
      )
      .output(
        z.object({
          /** A hosted page to open (PayPal, or Razorpay if its window cannot load). */
          checkoutUrl: z.string().nullable(),
          /** Razorpay: what the admin app needs to open Razorpay's checkout window on the page (the key id is public). */
          razorpayCheckout: z.object({ keyId: z.string(), subscriptionId: z.string() }).nullable(),
          /** Cashfree: a session the admin app opens with Cashfree's checkout script. */
          checkoutSession: z.object({ gateway: z.literal("cashfree"), sessionId: z.string(), mode: z.enum(["test", "live"]) }).nullable(),
          firstChargeAt: z.string().nullable(),
          testMode: z.boolean(),
        }),
      ),
    /** Store owner: applies a promo code after signup. A free code replaces the trial; a discount applies to the first payment. */
    redeemPromo: oc
      .route({ method: "POST", path: "/admin/plan-and-billing/promo" })
      .input(z.object({ code: z.string().min(3).max(40), planCode: z.string().max(40).optional() }))
      .output(z.object({ ok: z.boolean() })),
    cancelSubscription: oc
      .route({ method: "POST", path: "/admin/plan-and-billing/cancel-subscription" })
      .output(z.object({ cancelAt: z.string().nullable() })),
    cancelRequest: oc
      .route({ method: "POST", path: "/admin/plan-and-billing/cancel-request" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ ok: z.boolean() })),
  },

  // --- M8 Custom Domains (PLAN §8, ADR-007, ADR-017) ---
  domains: {
    list: oc
      .route({ method: "GET", path: "/admin/domains" })
      .output(z.array(CustomDomainItem)),
    add: oc
      .route({ method: "POST", path: "/admin/domains" })
      .input(
        z.object({
          hostname: z.string().min(3).max(253),
          prevalidateTxt: z.boolean().optional(),
        }),
      )
      .output(CustomDomainItem),
    verify: oc
      .route({ method: "POST", path: "/admin/domains/{id}/verify" })
      .input(z.object({ id: z.string().uuid() }))
      .output(CustomDomainVerifyResult),
    setPrimary: oc
      .route({ method: "POST", path: "/admin/domains/{id}/set-primary" })
      .input(z.object({ id: z.string().uuid() }))
      .output(
        z.object({
          success: z.boolean(),
          primaryHostname: z.string(),
        }),
      ),
    remove: oc
      .route({ method: "DELETE", path: "/admin/domains/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
  },

  quotes: {
    stats: oc
      .route({ method: "GET", path: "/admin/quotes/stats" })
      .output(QuoteStats),
    list: oc
      .route({ method: "GET", path: "/admin/quotes" })
      .input(
        z
          .object({
            tab: z.enum(["all", "needs_reply", "quote_sent", "expired", "accepted", "closed"]).default("all"),
            search: z.string().optional(),
            dateRange: z.enum(["any", "7d", "30d", "90d"]).default("any"),
            dateFrom: z.string().datetime().optional(),
            dateTo: z.string().datetime().optional(),
            customerType: z.enum(["all", "account", "guest"]).default("all"),
            limit: z.number().int().min(1).max(100).default(50),
            offset: z.number().int().min(0).default(0),
          })
          .optional(),
      )
      .output(z.object({ items: z.array(QuoteRequest), total: z.number() })),
    get: oc
      .route({ method: "GET", path: "/admin/quotes/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(QuoteRequest),
    updateNote: oc
      .route({ method: "PATCH", path: "/admin/quotes/{id}/note" })
      .input(z.object({ id: z.string().uuid(), adminNote: z.string().max(5000) }))
      .output(QuoteRequest),
    markLost: oc
      .route({ method: "POST", path: "/admin/quotes/{id}/lost" })
      .input(z.object({ id: z.string().uuid(), reason: z.string().optional() }))
      .output(QuoteRequest),
    reopen: oc
      .route({ method: "POST", path: "/admin/quotes/{id}/reopen" })
      .input(z.object({ id: z.string().uuid() }))
      .output(QuoteRequest),
    delete: oc
      .route({ method: "DELETE", path: "/admin/quotes/{id}" })
      .input(z.object({ id: z.string().uuid() }))
      .output(z.object({ success: z.boolean() })),
    linkOrder: oc
      .route({ method: "POST", path: "/admin/quotes/{id}/link-order" })
      .input(
        z.object({
          id: z.string().uuid(),
          orderId: z.string().uuid(),
          validDays: z.number().int().min(1).max(90).default(7),
          quoteNote: z.string().optional(),
        }),
      )
      .output(QuoteRequest),
  },

  abandonedCheckouts: {
    stats: oc
      .route({ method: "GET", path: "/admin/abandoned-checkouts/stats" })
      // Optional range on the cart's last activity, as on the list; without it the figures cover all time.
      .input(z.object({ dateFrom: z.string().datetime().optional(), dateTo: z.string().datetime().optional() }).optional())
      .output(AbandonedCheckoutStats),
    list: oc
      .route({ method: "GET", path: "/admin/abandoned-checkouts" })
      .input(
        z
          .object({
            view: z.enum(["all", "open", "recovered"]).default("all"),
            search: z.string().optional(),
            dateFrom: z.string().datetime().optional(),
            dateTo: z.string().datetime().optional(),
            emailStatus: z.enum(["all", "not_sent", "sent", "failed", "not_applicable"]).default("all"),
            sort: z.enum(["abandoned_desc", "abandoned_asc", "total_desc", "total_asc"]).default("abandoned_desc"),
            limit: z.number().int().min(1).max(100).default(50),
            offset: z.number().int().min(0).default(0),
          })
          .optional(),
      )
      .output(z.object({ items: z.array(AbandonedCheckoutItem), total: z.number().int() })),
    recoveryLink: oc
      .route({ method: "GET", path: "/admin/abandoned-checkouts/{cartId}/link" })
      .input(z.object({ cartId: z.string().uuid() }))
      .output(z.object({ url: z.string() })),
    messages: oc
      .route({ method: "GET", path: "/admin/abandoned-checkouts/{cartId}/messages" })
      .input(z.object({ cartId: z.string().uuid() }))
      .output(
        z.array(
          z.object({
            id: z.string().uuid(),
            kind: z.enum(["auto", "manual"]),
            subject: z.string(),
            status: z.enum(["queued", "sending", "sent", "failed", "skipped"]),
            note: z.string().nullable(),
            createdAt: z.string(),
            sentAt: z.string().nullable(),
          }),
        ),
      ),
    sendMessage: oc
      .route({ method: "POST", path: "/admin/abandoned-checkouts/{cartId}/messages" })
      .input(
        z.object({
          cartId: z.string().uuid(),
          subject: z.string().trim().min(1).max(150),
          message: z.string().trim().min(1).max(1000),
          discountCode: z.string().trim().max(60).optional(),
        }),
      )
      .output(z.object({ messageId: z.string().uuid() })),
  },

  finance: financeContract,
  analytics: analyticsContract,
  blog: blogContract,
  wishlist: adminWishlistContract,
  savedForms: adminSavedFormsContract,
  digital: adminDigitalContract,
  notifications: storeNotificationsContract,
};
