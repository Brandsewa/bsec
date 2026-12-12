import { notFound } from "next/navigation";
import { getB2bBuyer } from "@bs/domain";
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
