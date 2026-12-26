import { notFound } from "next/navigation";
import { getB2bBuyer, getCustomerAddresses } from "@bs/domain";
import type { Address } from "@/components/account/b2b/PurchaseOrderDialog.tsx";
import { accountContext } from "@/server/customer-session.ts";

/**
 * The signed-in trade buyer for an account page, or null when nobody is signed in (the gate shows sign-in). A signed-in
 * shopper who is not a trade buyer gets a 404. Trade prices are only ever read behind this, per request (never cached).
 */
export async function tradeContext() {
  const ctx = await accountContext();
  if (!ctx) return null;
  const buyer = await getB2bBuyer(ctx.store.rt, ctx.store.tenantId, ctx.customer.id);
  if (!buyer) notFound();
  return { rt: ctx.store.rt, tenantId: ctx.store.tenantId, buyer };
}

/** What the order pop-up can deliver to: the company's address and the buyer's own saved ones, the default marked. */
export async function orderAddresses(ctx: NonNullable<Awaited<ReturnType<typeof tradeContext>>>) {
  const rows = await getCustomerAddresses(ctx.rt._db.db, ctx.tenantId, ctx.buyer.customerId);
  const saved = rows
    .sort((a, z) => Number(z.isDefault) - Number(a.isDefault))
    .map((a) => ({
      id: a.id,
      isDefault: a.isDefault,
      address: { fullName: a.name, phone: a.phone, addressLine1: a.line1, addressLine2: [a.line2, a.landmark].filter(Boolean).join(", ") || undefined, city: a.city, state: a.stateCode, pincode: a.pincode, country: a.country } satisfies Address,
    }));
  return { companyAddress: ctx.buyer.company.shippingAddress as Address | null, saved };
}
