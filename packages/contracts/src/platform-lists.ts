/** Super Admin lists: one page of rows, the total, and a count per tab (docs/SUPERADMIN-IMPROVEMENT-PLAN.md section 5). */
import { oc } from "@orpc/contract";
import { z } from "zod";

export const ListPageInput = z.object({
  page: z.number().int().min(1).max(100_000).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
  search: z.string().max(100).optional(),
  sort: z.string().max(20).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
});
export type ListPageInput = z.infer<typeof ListPageInput>;

const Instant = z.string().datetime({ offset: true });
const page = <T extends z.ZodTypeAny>(row: T) => z.object({ rows: z.array(row), total: z.number().int(), counts: z.record(z.string(), z.number().int()) });

/** paid: pays us now. test: on a hidden live-billing test plan. free: never charged. none: no subscription recorded. */
export const StoreBillingState = z.enum(["paid", "trial", "past_due", "free", "test", "cancelled", "none"]);
export type StoreBillingState = z.infer<typeof StoreBillingState>;

export const StoreListInput = ListPageInput.extend({
  tab: z.enum(["all", "active", "trial", "attention", "suspended", "closed", "deletion"]).optional(),
  status: z.enum(["provisioning", "trial", "active", "past_due", "suspended", "archived", "closed", "deletion_requested", "deleted"]).optional(),
  plan: z.string().max(40).optional(),
  billing: StoreBillingState.optional(),
  /** Two-letter country code, or "other" for every store outside India. */
  country: z.string().max(5).optional(),
  trialEnding: z.boolean().optional(),
  from: Instant.optional(),
  to: Instant.optional(),
});
export type StoreListInput = z.infer<typeof StoreListInput>;
export const StoreListRow = z.object({
  id: z.string(),
  storeNumber: z.number().int().nullable(),
  name: z.string(),
  slug: z.string(),
  hostname: z.string().nullable(),
  status: z.string(),
  ownerEmail: z.string().nullable(),
  ownerName: z.string().nullable(),
  country: z.string().nullable(),
  currency: z.string().nullable(),
  tier: z.string().nullable(),
  planCode: z.string().nullable(),
  planName: z.string().nullable(),
  billing: StoreBillingState,
  interval: z.string().nullable(),
  periodEnd: z.string().nullable(),
  attention: z.array(z.enum(["past_due", "trial_ending", "domain_failed", "ready_to_delete"])),
  orders30d: z.number().int(),
  products: z.number().int(),
  lastOrderAt: z.string().nullable(),
  createdAt: z.string(),
});
export type StoreListRow = z.infer<typeof StoreListRow>;

export const DomainListInput = ListPageInput.extend({
  tab: z.enum(["all", "attention", "custom", "subdomain"]).optional(),
  status: z.string().max(30).optional(),
  ssl: z.enum(["active", "pending"]).optional(),
  primary: z.enum(["yes", "no"]).optional(),
  tenantId: z.string().uuid().optional(),
});
export type DomainListInput = z.infer<typeof DomainListInput>;
export const DomainListRow = z.object({
  id: z.string(),
  tenantId: z.string(),
  storeName: z.string(),
  storeSlug: z.string(),
  hostname: z.string(),
  type: z.string(),
  isPrimary: z.boolean(),
  status: z.string(),
  sslStatus: z.string().nullable(),
  failureReason: z.string().nullable(),
  /** What the domain's own DNS and a real request showed: dns_missing, dns_wrong, dns_ok, reachable. */
  routingStatus: z.string().nullable(),
  records: z.array(z.object({ type: z.enum(["CNAME", "TXT"]), name: z.string(), value: z.string() })),
  lastCheckedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type DomainListRow = z.infer<typeof DomainListRow>;

export const SubscriptionListInput = ListPageInput.extend({
  tab: z.enum(["all", "trial", "paid", "past_due", "free"]).optional(),
  billing: StoreBillingState.optional(),
  plan: z.string().max(40).optional(),
  gateway: z.enum(["razorpay", "cashfree", "paypal", "none"]).optional(),
  currency: z.enum(["INR", "USD"]).optional(),
  from: Instant.optional(),
  to: Instant.optional(),
});
export type SubscriptionListInput = z.infer<typeof SubscriptionListInput>;
export const SubscriptionListRow = z.object({
  tenantId: z.string(),
  storeName: z.string(),
  storeSlug: z.string(),
  storeStatus: z.string(),
  planCode: z.string().nullable(),
  planName: z.string().nullable(),
  billing: StoreBillingState,
  interval: z.string().nullable(),
  /** Set only when automatic payment exists at a gateway. */
  gateway: z.string().nullable(),
  paymentApproved: z.boolean(),
  periodEnd: z.string().nullable(),
  cancelAt: z.string().nullable(),
  currency: z.enum(["INR", "USD"]),
  /** Per billing period after a running discount, in minor units. */
  amount: z.number(),
  monthlyAmount: z.number(),
  promotion: z.string().nullable(),
  promotionCode: z.string().nullable(),
});
export type SubscriptionListRow = z.infer<typeof SubscriptionListRow>;

export const InvoiceListInput = ListPageInput.extend({
  status: z.enum(["issued", "paid", "trial", "void", "refunded"]).optional(),
  currency: z.enum(["INR", "USD"]).optional(),
  gateway: z.enum(["razorpay", "cashfree", "paypal"]).optional(),
  tenantId: z.string().uuid().optional(),
  from: Instant.optional(),
  to: Instant.optional(),
});
export type InvoiceListInput = z.infer<typeof InvoiceListInput>;
export const InvoiceListRow = z.object({
  id: z.string(),
  tenantId: z.string(),
  storeName: z.string(),
  number: z.string(),
  amountPaise: z.number(),
  taxPaise: z.number(),
  refundedPaise: z.number(),
  currency: z.string(),
  status: z.string(),
  gateway: z.string().nullable(),
  gatewayMode: z.string().nullable(),
  issuedAt: z.string(),
  paidAt: z.string().nullable(),
});
export type InvoiceListRow = z.infer<typeof InvoiceListRow>;

export const SignupListInput = ListPageInput.extend({
  step: z.string().max(40).optional(),
  finished: z.enum(["yes", "no"]).optional(),
  from: Instant.optional(),
  to: Instant.optional(),
});
export type SignupListInput = z.infer<typeof SignupListInput>;
export const SignupListRow = z.object({
  id: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  name: z.string().nullable(),
  businessName: z.string().nullable(),
  desiredSlug: z.string().nullable(),
  industry: z.string().nullable(),
  source: z.string().nullable(),
  step: z.string(),
  storeId: z.string().nullable(),
  storeName: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SignupListRow = z.infer<typeof SignupListRow>;

export const SupportListInput = ListPageInput.extend({
  tab: z.enum(["all", "active", "waiting", "ended"]).optional(),
  tenantId: z.string().uuid().optional(),
  staffId: z.string().uuid().optional(),
  from: Instant.optional(),
  to: Instant.optional(),
});
export type SupportListInput = z.infer<typeof SupportListInput>;
export const SupportListRow = z.object({
  id: z.string(),
  tenantId: z.string(),
  storeName: z.string(),
  storeSlug: z.string(),
  staffId: z.string(),
  staffEmail: z.string(),
  staffName: z.string().nullable(),
  reason: z.string(),
  ticketRef: z.string(),
  scope: z.enum(["read_only", "write"]),
  consent: z.enum(["owner_approved", "standing_consent", "emergency"]),
  status: z.enum(["pending_owner_approval", "active", "denied", "ended", "expired"]),
  startedAt: z.string(),
  expiresAt: z.string(),
  endedAt: z.string().nullable(),
  actionsCount: z.number().int(),
});
export type SupportListRow = z.infer<typeof SupportListRow>;

export const AuditListInput = ListPageInput.extend({
  tenantId: z.string().uuid().optional(),
  actorId: z.string().uuid().optional(),
  /** The part of an action before the first dot, such as "tenant" or "feature_flag". */
  area: z.string().max(60).optional(),
  archived: z.enum(["hide", "only", "all"]).optional(),
  from: Instant.optional(),
  to: Instant.optional(),
});
export type AuditListInput = z.infer<typeof AuditListInput>;
export const AuditListRow = z.object({
  id: z.string(),
  actorId: z.string().nullable(),
  actorEmail: z.string().nullable(),
  actorName: z.string().nullable(),
  actorType: z.string(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  tenantId: z.string().nullable(),
  storeName: z.string().nullable(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  requestId: z.string().nullable(),
  diff: z.any().nullable(),
  archived: z.boolean(),
  createdAt: z.string(),
});
export type AuditListRow = z.infer<typeof AuditListRow>;

export const WebhookListInput = ListPageInput.extend({
  gateway: z.enum(["razorpay", "cashfree", "paypal"]),
  result: z.enum(["processed", "refused", "other"]).optional(),
  from: Instant.optional(),
  to: Instant.optional(),
});
export type WebhookListInput = z.infer<typeof WebhookListInput>;
/** One message a billing gateway sent us. `signatureValid: false` means the saved secret did not match. */
export const WebhookListRow = z.object({
  id: z.string(),
  eventType: z.string(),
  /** The new state a "status changed" message carries, for example CANCELLED. */
  detail: z.string().nullable(),
  signatureValid: z.boolean(),
  status: z.string(),
  error: z.string().nullable(),
  attempts: z.number().int(),
  receivedAt: z.string(),
  updatedAt: z.string(),
});
export type WebhookListRow = z.infer<typeof WebhookListRow>;

export const platformListsContract = {
  stores: oc.route({ method: "GET", path: "/platform/lists/stores" }).input(StoreListInput).output(page(StoreListRow)),
  domains: oc.route({ method: "GET", path: "/platform/lists/domains" }).input(DomainListInput).output(page(DomainListRow)),
  subscriptions: oc.route({ method: "GET", path: "/platform/lists/subscriptions" }).input(SubscriptionListInput).output(page(SubscriptionListRow)),
  invoices: oc.route({ method: "GET", path: "/platform/lists/invoices" }).input(InvoiceListInput).output(page(InvoiceListRow)),
  billingWebhooks: oc.route({ method: "GET", path: "/platform/lists/billing-webhooks" }).input(WebhookListInput).output(page(WebhookListRow)),
  signups: oc.route({ method: "GET", path: "/platform/lists/signups" }).input(SignupListInput).output(page(SignupListRow)),
  support: oc.route({ method: "GET", path: "/platform/lists/support" }).input(SupportListInput).output(page(SupportListRow)),
  audit: oc.route({ method: "GET", path: "/platform/lists/audit" }).input(AuditListInput).output(page(AuditListRow)),
  auditFilters: oc.route({ method: "GET", path: "/platform/lists/audit-filters" }).output(z.object({ people: z.array(z.object({ id: z.string(), email: z.string() })), areas: z.array(z.string()) })),
};
