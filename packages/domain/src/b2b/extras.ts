import { and, asc, eq, inArray } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import { createPresignedReturnPhotoUpload, finalizeReturnPhoto } from "../orders/return-photos.ts";
import type { Runtime } from "../runtime.ts";
import { getB2bBuyer, submitPurchaseOrder, type CartInput, type PurchaseOrderInput } from "./buyer.ts";
import type { B2bAddress, Buyer } from "./companies.ts";
import { audit, bad, dbOf, notFound, type Tx } from "./common.ts";
import { assertB2bPlan } from "./entitlement.ts";
import { orderRow } from "./views.ts";

/** Claim photos and staff ordering for a company (plan "Later"). */

async function claimOrderId(rt: Runtime, tenantId: string, buyer: Buyer, b2bOrderId: string): Promise<string> {
  const order = await withTenant(dbOf(rt), tenantId, (tx) => orderRow(tx, tenantId, b2bOrderId));
  if (order.companyId !== buyer.company.id || !order.orderId) throw notFound("Order");
  return order.orderId;
}

const uploadContext = (tenantId: string): TenantContext => ({ tenantId, storeStatus: "live", actor: { type: "system" }, roles: [], permissions: [], requestId: crypto.randomUUID() });

/** Photos of damaged goods go to the private bucket the return photos use. */
export async function startClaimPhoto(rt: Runtime, tenantId: string, buyer: Buyer, input: { id: string; filename: string; mime: string; bytes: number }) {
  const orderId = await claimOrderId(rt, tenantId, buyer, input.id);
  return createPresignedReturnPhotoUpload(rt, uploadContext(tenantId), { orderId, filename: input.filename, mime: input.mime, bytes: input.bytes });
}

export async function finishClaimPhoto(rt: Runtime, tenantId: string, buyer: Buyer, input: { id: string; mediaId: string; storageKey: string }) {
  const orderId = await claimOrderId(rt, tenantId, buyer, input.id);
  return finalizeReturnPhoto(rt, uploadContext(tenantId), { orderId, mediaId: input.mediaId, storageKey: input.storageKey });
}

/** Only photos uploaded for this very order may be attached to its claim. */
export async function ownClaimPhotos(tx: Tx, tenantId: string, orderId: string, photoIds: readonly string[]): Promise<string[]> {
  const ids = [...new Set(photoIds)];
  if (ids.length > 5) throw bad("Attach at most 5 photos");
  if (ids.length === 0) return [];
  const rows = await tx.select({ id: schema.media.id, storageKey: schema.media.storageKey }).from(schema.media).where(and(eq(schema.media.tenantId, tenantId), inArray(schema.media.id, ids)));
  if (rows.length !== ids.length || rows.some((r) => !r.storageKey.includes(`/returns/${orderId}/`))) throw bad("One of the photos is not from this order. Upload it again.");
  return ids;
}

/** A salesperson sends a purchase order for a company, which then goes through the same steps as the buyer's own. */
export async function createOrderForCompany(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; lines: CartInput; note?: string | undefined; poNumber?: string | undefined; shippingAddress?: B2bAddress | undefined; charges?: PurchaseOrderInput["charges"] },
) {
  assertPermission(ctx, "orders.write");
  await assertB2bPlan(dbOf(rt), ctx.tenantId);
  const { id: companyId, ...order } = input;
  const c = order.charges;
  if (c && ![c.shippingAmount, c.packagingAmount, c.otherAmount].every((n) => Number.isInteger(n) && n >= 0 && n <= 100_000_000)) throw bad("Charges must be zero or more");
  if (c && c.otherAmount > 0 && !c.otherLabel?.trim()) throw bad("Say what the other charge is for");
  const contacts = await withTenant(dbOf(rt), ctx.tenantId, (tx) =>
    tx.select({ customerId: schema.b2bContacts.customerId }).from(schema.b2bContacts).where(and(eq(schema.b2bContacts.tenantId, ctx.tenantId), eq(schema.b2bContacts.companyId, companyId))).orderBy(asc(schema.b2bContacts.createdAt)),
  );
  let buyer: Buyer | null = null;
  for (const contact of contacts) {
    buyer = await getB2bBuyer(rt, ctx.tenantId, contact.customerId);
    if (buyer) break;
  }
  if (!buyer) throw bad("Invite a buyer who has set a password, and keep the company active, before ordering for them");
  const created = await submitPurchaseOrder(rt, ctx.tenantId, buyer, order);
  await withTenant(dbOf(rt), ctx.tenantId, (tx) => audit(tx, ctx, "b2b.order_created_for_company", "b2b_order", created.id, { companyId, number: created.number }));
  return created;
}
