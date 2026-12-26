import { oc } from "@orpc/contract";
import { z } from "zod";

/** Store admin contract for B2B ordering (ADR-062). Money is in minor units; dates travel as ISO strings. */

const id = z.string().uuid();
const money = z.number().int().min(0).max(1_000_000_000);
const qty = z.number().int().min(0).max(100_000);

export const B2bBalanceDue = z.enum(["before_dispatch", "on_delivery", "after_delivery", "after_invoice"]);
export type B2bBalanceDue = z.infer<typeof B2bBalanceDue>;

export const B2bPaymentTerm = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(80),
  advancePercent: z.number().int().min(0).max(100),
  balanceDue: B2bBalanceDue,
  balanceDays: z.number().int().min(0).max(365),
});
export type B2bPaymentTerm = z.infer<typeof B2bPaymentTerm>;

export const B2bSettingsSchema = z.object({
  enabled: z.boolean(),
  paymentTerms: z.array(B2bPaymentTerm).min(1).max(20),
  defaultTermId: z.string().min(1),
  allowOnline: z.boolean(),
  allowBankTransfer: z.boolean(),
  bankDetails: z.string().max(2000),
  claimWindowDays: z.number().int().min(0).max(90),
  validityDays: z.number().int().min(1).max(180),
});
export type B2bSettingsData = z.infer<typeof B2bSettingsSchema>;
/** `planIncluded` is false on a plan without B2B (it starts at Growth): the data stays, new trade business is refused. */
export const B2bSettingsView = B2bSettingsSchema.extend({ planIncluded: z.boolean() });
export type B2bSettingsViewData = z.infer<typeof B2bSettingsView>;

export const B2bAddressSchema = z.object({
  companyName: z.string().trim().max(160).optional(),
  fullName: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(5).max(20),
  addressLine1: z.string().trim().min(1).max(200),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100),
  // Empty where the country has no states or no postal codes; the forms require them where they exist.
  state: z.string().trim().max(100),
  pincode: z.string().trim().max(12),
  country: z.string().trim().max(60).optional(),
});
export type B2bAddressData = z.infer<typeof B2bAddressSchema>;

const Slab = z.object({ minQty: z.number().int().min(2).max(100_000), unitPrice: money });
const ItemRule = z.object({
  fixedPrice: money.nullable(),
  minQty: z.number().int().min(1).max(100_000).nullable(),
  step: z.number().int().min(1).max(100_000).nullable(),
  hidden: z.boolean(),
  /** Quantity override: any quantity can be ordered, whatever the stock. */
  ignoreStock: z.boolean().optional(),
  freeEvery: z.number().int().min(1).max(100_000).nullable().optional(),
  freeQty: z.number().int().min(1).max(100_000).nullable().optional(),
  breaks: z.array(Slab).max(10),
});

export interface B2bPriceList {
  id: string;
  code: string;
  name: string;
  basePriceListId: string | null;
  adjustmentBps: number;
  method: "percent" | "margin_mrp";
  minOrderValue: number | null;
  companies: number;
  overrides: number;
}

export interface B2bPriceListItems {
  list: { id: string; name: string; basePriceListId: string | null; adjustmentBps: number; method: "percent" | "margin_mrp"; minOrderValue: number | null };
  items: Array<{
    variantId: string;
    productId: string;
    productTitle: string;
    variantTitle: string;
    sku: string | null;
    basePrice: number;
    price: number;
    fixedPrice: number | null;
    minQty: number | null;
    step: number | null;
    freeEvery: number | null;
    freeQty: number | null;
    hidden: boolean;
    ignoreStock: boolean;
    breaks: Array<{ minQty: number; unitPrice: number }>;
  }>;
  total: number;
  page: number;
  pageSize: number;
}

export interface B2bCompanyList {
  items: Array<{ id: string; code: string; name: string; gstin: string | null; status: "active" | "inactive"; priceListName: string | null; contacts: number }>;
  total: number;
  page: number;
}

export interface B2bPricePreview {
  variantId: string;
  productTitle: string;
  variantTitle: string;
  sku: string | null;
  basePrice: number;
  unitPrice: number;
  source: "slab" | "fixed" | "adjusted" | "base";
  sourceList: string | null;
  minQty: number;
  step: number;
  hidden: boolean;
}

export interface B2bStatement {
  outstanding: number;
  overdue: number;
  overdueOrders: string[];
  creditLimit: number | null;
  holdWhenOverdue: boolean;
  entries: Array<{ entryNo: string; orderId: string; transactionId: string | null; document: string | null; date: string; kind: "order" | "payment" | "refund" | "credit"; reference: string; debit: number; credit: number; balance: number }>;
}

export interface B2bCompanyDetail {
  id: string;
  code: string;
  priceListName: string | null;
  name: string;
  gstin: string | null;
  status: "active" | "inactive";
  priceListId: string | null;
  termId: string | null;
  shippingAddress: B2bAddressData | null;
  billingAddress: B2bAddressData | null;
  note: string | null;
  outstanding: number;
  creditLimit: number | null;
  holdWhenOverdue: boolean;
  /** What the store must switch on before a buyer sees trade features; the company page explains each. */
  access: { enabled: boolean; planIncluded: boolean };
  contacts: Array<{ id: string; customerId: string; name: string; email: string; phone: string | null; verified: boolean }>;
  orders: Array<{ id: string; number: string; stage: B2bStage; grandTotal: number; owed: number | null; createdAt: string }>;
}

export type B2bStage = "draft" | "po_submitted" | "so_sent" | "change_requested" | "expired" | "declined" | "cancelled" | "confirmed" | "dispatched" | "delivered" | "closed";

export interface B2bOrderList {
  items: Array<{ id: string; number: string; companyName: string; buyerPoNumber: string | null; stage: B2bStage; grandTotal: number; owed: number; toVerify: number; openClaim: number; overdue: boolean; createdAt: string; archived: boolean; canCancel: boolean; canArchive: boolean }>;
  total: number;
  page: number;
}

export interface B2bMessageData {
  id: string;
  author: "merchant" | "buyer";
  authorName: string;
  kind: "message" | "change" | "note" | "decline" | "cancel";
  body: string;
  createdAt: string;
}

export interface B2bOrderDetail {
  id: string;
  messages: B2bMessageData[];
  archived: boolean;
  number: string;
  stage: B2bStage;
  buyerPoNumber: string | null;
  buyerNote: string | null;
  merchantNote: string | null;
  declineReason: string | null;
  changeNote: string | null;
  version: number;
  currency: string;
  lines: Array<{ id: string; variantId: string | null; productTitle: string; variantTitle: string | null; sku: string | null; requestedQty: number; quantity: number; listUnitPrice: number; unitPrice: number; priceReason: string | null; stock: number | null }>;
  shippingAmount: number;
  packagingAmount: number;
  otherAmount: number;
  otherLabel: string | null;
  subtotal: number;
  taxTotal: number;
  grandTotal: number;
  termName: string | null;
  advancePercent: number;
  balanceDue: B2bBalanceDue;
  balanceDays: number;
  termsText: string;
  allowOnline: boolean;
  allowBankTransfer: boolean;
  validUntil: string | null;
  shippingAddress: Record<string, string>;
  orderId: string | null;
  createdAt: string;
  money: { grandTotal: number; deducted: number; payable: number; verified: number; submitted: number; owed: number; refundDue: number; openClaim: number; advanceAmount: number; dueNow: number; dispatchNeeds: number };
  balanceDueOn: string | null;
  /** When the buyer confirmed the goods arrived, if they did. */
  receivedAt: string | null;
  overdue: boolean;
  delivery: { orderNumber: string; fulfillmentStatus: string; deliveredAt: string | null; carrier: string | null; awb: string | null; trackingUrl: string | null } | null;
  payments: Array<{ id: string; amount: number; method: string; status: string; reference: string | null; shortReason: string | null; shortNote: string | null; submittedBy: string; rejectReason: string | null; voucherNumber: string | null; createdAt: string }>;
  claims: Array<{ id: string; type: string; lines: Array<{ orderItemId: string; title: string; quantity: number; amount: number }>; amount: number; note: string; status: string; acceptedAmount: number; decisionNote: string | null; createdAt: string; photoIds: string[]; photos?: Array<{ id: string; url: string; filename: string }> | undefined }>;
  company: { id: string; name: string; gstin: string | null; termId: string | null };
  buyer: { name: string; email: string } | null;
  defaults: { paymentTerms: B2bPaymentTerm[]; termId: string; allowOnline: boolean; allowBankTransfer: boolean; validityDays: number };
}

export const B2bSalesOrderInput = z.object({
  id,
  lines: z.array(z.object({ id, quantity: qty, unitPrice: money, priceReason: z.string().max(300).nullable().optional() })).max(200),
  shippingAmount: money,
  packagingAmount: money,
  otherAmount: money,
  otherLabel: z.string().max(80).nullable().optional(),
  termName: z.string().max(80),
  advancePercent: z.number().int().min(0).max(100),
  balanceDue: B2bBalanceDue,
  balanceDays: z.number().int().min(0).max(365),
  allowOnline: z.boolean(),
  allowBankTransfer: z.boolean(),
  validDays: z.number().int().min(1).max(180),
  merchantNote: z.string().max(2000).nullable().optional(),
});
export type B2bSalesOrderData = z.infer<typeof B2bSalesOrderInput>;

const Ok = z.object({ ok: z.boolean() });
const Bulk = z.object({ results: z.array(z.object({ id: z.string(), ok: z.boolean(), reason: z.string().optional() })), successCount: z.number().int(), skippedCount: z.number().int() });
const ids = z.array(id).min(1).max(100);

export interface B2bOrderCatalog {
  products: Array<{
    productId: string;
    title: string;
    image: string | null;
    variants: Array<{ variantId: string; title: string; sku: string | null; price: number; minQty: number; step: number; breaks: Array<{ minQty: number; unitPrice: number }>; scheme: string | null }>;
  }>;
  total: number;
  page: number;
  pageSize: number;
  /** Paise; 0 when the company's price list has no minimum order value. */
  minOrderValue: number;
}
const route = (method: "GET" | "POST" | "DELETE", path: `/${string}`) => oc.route({ method, path });

export const b2bAdminContract = {
  settings: {
    get: route("GET", "/admin/b2b/settings").output(B2bSettingsView),
    save: route("POST", "/admin/b2b/settings").input(B2bSettingsSchema).output(B2bSettingsView),
  },
  priceLists: {
    list: route("GET", "/admin/b2b/price-lists").output(z.custom<B2bPriceList[]>()),
    save: route("POST", "/admin/b2b/price-lists")
      .input(z.object({ id: id.optional(), name: z.string().min(1).max(80), basePriceListId: id.nullable(), adjustmentBps: z.number().int().min(-10_000).max(100_000), method: z.enum(["percent", "margin_mrp"]).optional(), minOrderValue: z.number().int().min(0).max(1_000_000_000).nullable().optional() }))
      .output(z.object({ id })),
    delete: route("POST", "/admin/b2b/price-lists/{id}/delete").input(z.object({ id })).output(Ok),
    items: route("GET", "/admin/b2b/price-lists/{id}/items")
      .input(z.object({ id, q: z.string().max(100).optional(), page: z.coerce.number().int().min(1).optional(), pageSize: z.coerce.number().int().min(1).max(500).optional() }))
      .output(z.custom<B2bPriceListItems>()),
    saveItems: route("POST", "/admin/b2b/price-lists/{id}/items")
      .input(z.object({ id, items: z.array(ItemRule.extend({ variantId: id })).max(2000) }))
      .output(z.object({ saved: z.number().int() })),
    import: route("POST", "/admin/b2b/price-lists/{id}/import")
      .input(z.object({ id, apply: z.boolean(), rows: z.array(ItemRule.partial().extend({ sku: z.string().max(100), problem: z.string().max(300).optional() })).max(5000) }))
      .output(z.object({ ready: z.number().int(), applied: z.boolean(), errors: z.array(z.object({ row: z.number().int(), sku: z.string(), message: z.string() })), warnings: z.array(z.object({ row: z.number().int(), sku: z.string(), message: z.string() })) })),
  },
  companies: {
    list: route("GET", "/admin/b2b/companies")
      .input(z.object({ q: z.string().max(100).optional(), page: z.coerce.number().int().min(1).optional() }))
      .output(z.custom<B2bCompanyList>()),
    get: route("GET", "/admin/b2b/companies/{id}").input(z.object({ id })).output(z.custom<B2bCompanyDetail>()),
    tally: route("GET", "/admin/b2b/tally").input(z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })).output(z.custom<{ xml: string; vouchers: number }>()),
    createOrder: route("POST", "/admin/b2b/companies/{id}/orders")
      .input(
        z.object({
          id,
          lines: z.array(z.object({ variantId: id, quantity: z.number().int().min(1).max(100_000) })).min(1).max(200),
          poNumber: z.string().max(60).optional(),
          note: z.string().max(2000).optional(),
          shippingAddress: B2bAddressSchema.optional(),
          charges: z.object({ shippingAmount: money, packagingAmount: money, otherAmount: money, otherLabel: z.string().max(80).optional() }).optional(),
        }),
      )
      .output(z.custom<{ id: string; number: string }>()),
    catalog: route("GET", "/admin/b2b/companies/{id}/catalog")
      .input(z.object({ id, q: z.string().max(100).optional(), page: z.coerce.number().int().min(1).optional() }))
      .output(z.custom<B2bOrderCatalog>()),
    prices: route("GET", "/admin/b2b/companies/{id}/prices").input(z.object({ id, q: z.string().max(100).optional(), quantity: z.coerce.number().int().min(1).max(100_000).optional() })).output(z.custom<B2bPricePreview[]>()),
    statement: route("GET", "/admin/b2b/companies/{id}/statement").input(z.object({ id })).output(z.custom<B2bStatement>()),
    save: route("POST", "/admin/b2b/companies")
      .input(
        z.object({
          id: id.optional(),
          name: z.string().min(1).max(160),
          gstin: z.string().max(20).nullable().optional(),
          status: z.enum(["active", "inactive"]),
          priceListId: id.nullable(),
          termId: z.string().max(60).nullable(),
          creditLimit: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
          holdWhenOverdue: z.boolean().optional(),
          shippingAddress: B2bAddressSchema.nullable(),
          billingAddress: B2bAddressSchema.nullable(),
          note: z.string().max(2000).nullable().optional(),
        }),
      )
      .output(z.object({ id })),
    delete: route("POST", "/admin/b2b/companies/{id}/delete").input(z.object({ id })).output(Ok),
    addContact: route("POST", "/admin/b2b/companies/{companyId}/contacts").input(z.object({ companyId: id, email: z.string().email(), name: z.string().max(120) })).output(Ok),
    removeContact: route("POST", "/admin/b2b/contacts/{id}/delete").input(z.object({ id })).output(Ok),
  },
  orders: {
    list: route("GET", "/admin/b2b/orders")
      .input(z.object({ tab: z.enum(["all", "new", "sent", "open", "attention", "archived"]).optional(), q: z.string().max(100).optional(), page: z.coerce.number().int().min(1).optional(), from: z.string().datetime().optional(), to: z.string().datetime().optional() }))
      .output(z.custom<B2bOrderList>()),
    get: route("GET", "/admin/b2b/orders/{id}").input(z.object({ id })).output(z.custom<B2bOrderDetail>()),
    cancel: route("POST", "/admin/b2b/orders/cancel").input(z.object({ ids, reason: z.string().min(1).max(1000) })).output(Bulk),
    archive: route("POST", "/admin/b2b/orders/archive").input(z.object({ ids, archived: z.boolean() })).output(Bulk),
    delete: route("POST", "/admin/b2b/orders/delete").input(z.object({ ids })).output(Bulk),
    message: route("POST", "/admin/b2b/orders/{id}/messages").input(z.object({ id, body: z.string().min(1).max(2000) })).output(Ok),
    preview: route("POST", "/admin/b2b/orders/{id}/preview").input(B2bSalesOrderInput).output(z.object({ subtotal: z.number(), taxTotal: z.number(), grandTotal: z.number(), minOrderValue: z.number() })),
    send: route("POST", "/admin/b2b/orders/{id}/send").input(B2bSalesOrderInput).output(z.custom<B2bOrderDetail>()),
    decline: route("POST", "/admin/b2b/orders/{id}/decline").input(z.object({ id, reason: z.string().min(1).max(1000) })).output(z.custom<B2bOrderDetail>()),
    place: route("POST", "/admin/b2b/orders/{id}/place").input(z.object({ id })).output(z.custom<B2bOrderDetail>()),
    verifyPayment: route("POST", "/admin/b2b/payments/{paymentId}/verify").input(z.object({ paymentId: id, approve: z.boolean(), reason: z.string().max(500).optional() })).output(Ok),
    recordPayment: route("POST", "/admin/b2b/orders/{id}/payments")
      .input(z.object({ id, amount: money, method: z.enum(["bank_transfer", "cash", "cheque", "other", "refund"]), reference: z.string().max(100).optional() }))
      .output(Ok),
    decideClaim: route("POST", "/admin/b2b/claims/{claimId}/decide")
      .input(z.object({ claimId: id, decision: z.enum(["accepted", "partly_accepted", "rejected"]), acceptedAmount: money.optional(), note: z.string().max(1000).optional() }))
      .output(Ok),
  },
};
