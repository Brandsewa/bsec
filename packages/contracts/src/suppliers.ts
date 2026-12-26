import { oc } from "@orpc/contract";
import { z } from "zod";

/** Supplier apps (Supliful, Roastify), store admin side (ADR-078). API keys are write-only. */
const Uuid = z.string().uuid();
const Ok = z.object({ success: z.literal(true) });
export const SupplierProvider = z.enum(["supliful", "roastify"]);
export type SupplierProvider = z.infer<typeof SupplierProvider>;
const One = z.object({ provider: SupplierProvider });

export const SupplierOverview = z.object({
  keySet: z.boolean(),
  testMode: z.boolean(),
  settings: z.object({ approval: z.enum(["auto", "manual"]), mode: z.enum(["test", "live"]) }),
  linkedVariants: z.number().int(),
  soldOutVariants: z.number().int(),
  lastSyncedAt: z.string().nullable(),
  currency: z.string(),
});
export type SupplierOverview = z.infer<typeof SupplierOverview>;

export const SupplierCatalogItem = z.object({
  id: z.string(),
  name: z.string(),
  image: z.string().nullable(),
  available: z.boolean(),
  variants: z.array(
    z.object({ sku: z.string(), title: z.string(), costMinor: z.number().nullable(), costCurrency: z.string().nullable(), available: z.boolean() }),
  ),
  /** Our product, once imported. */
  productId: Uuid.nullable(),
});
export type SupplierCatalogItem = z.infer<typeof SupplierCatalogItem>;

export const SupplierOrderStatus = z.enum(["pending_approval", "queued", "sending", "sent", "completed", "failed", "cancelled"]);
export const SupplierOrderRecord = z.object({
  id: Uuid,
  orderId: Uuid,
  orderNumber: z.string(),
  status: SupplierOrderStatus,
  test: z.boolean(),
  problem: z.string().nullable(),
  supplierStatus: z.string().nullable(),
  externalOrderId: z.string().nullable(),
  items: z.array(z.object({ title: z.string(), sku: z.string(), quantity: z.number().int() })),
  tracking: z.array(z.object({ number: z.string().nullable(), url: z.string().nullable() })),
  createdAt: z.string(),
});
export type SupplierOrderRecord = z.infer<typeof SupplierOrderRecord>;

const ById = One.extend({ id: Uuid });

export const suppliersContract = {
  overview: oc.input(One).output(SupplierOverview),
  saveKey: oc.input(One.extend({ key: z.string().min(8).max(300) })).output(Ok),
  clearKey: oc.input(One).output(Ok),
  testConnection: oc.input(One).output(z.object({ ok: z.boolean(), message: z.string() })),
  catalog: oc
    .input(One.extend({ cursor: z.string().max(500).optional() }))
    .output(z.object({ products: z.array(SupplierCatalogItem), nextCursor: z.string().nullable() })),
  importProducts: oc
    .input(One.extend({ items: z.array(z.object({ id: z.string().min(1).max(100), price: z.number().int().positive() })).min(1).max(25) }))
    .output(z.object({ results: z.array(z.object({ id: z.string(), productId: Uuid.nullable(), error: z.string().nullable() })) })),
  sync: oc.input(One).output(z.object({ checked: z.number().int(), changed: z.number().int() })),
  orders: oc.input(One.extend({ view: z.enum(["all", "problems", "waiting"]) })).output(z.array(SupplierOrderRecord)),
  approveOrder: oc.input(ById).output(Ok),
  retryOrder: oc.input(ById).output(Ok),
  cancelOrder: oc.input(ById).output(Ok),
};
