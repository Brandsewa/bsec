import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeDownload, checkStorefrontRateLimit, getClientIp } from "@bs/domain";
import { currentCustomer, resolveStore } from "@/server/customer-session.ts";

const Query = z.object({ e: z.string().uuid(), a: z.string().uuid() });

/**
 * One file of one purchase (ADR-060). Requires the buyer's own sign-in: the purchase must belong to the signed-in customer.
 * Answers with a redirect to a one-minute signed link, or back to the library with the reason. Never cached.
 */
export async function GET(req: Request) {
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };
  // A download starts from this store's own library page; a link from another site is not honoured.
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site") return NextResponse.json({ error: "Forbidden" }, { status: 403, headers });

  const store = await resolveStore(req);
  if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404, headers });
  const origin = new URL(req.url).origin;
  const back = (reason: string) => NextResponse.redirect(`${origin}/account/downloads?notice=${encodeURIComponent(reason)}`, { status: 303, headers });

  const customer = await currentCustomer(store);
  if (!customer) return NextResponse.redirect(`${origin}/account/downloads`, { status: 303, headers });

  const url = new URL(req.url);
  const parsed = Query.safeParse({ e: url.searchParams.get("e"), a: url.searchParams.get("a") });
  if (!parsed.success) return back("not_found");

  try {
    await checkStorefrontRateLimit(store.rt._db.db, store.tenantId);
  } catch {
    return back("rate_limited");
  }
  const decision = await authorizeDownload(store.rt._db.db, {
    tenantId: store.tenantId,
    customerId: customer.id,
    entitlementId: parsed.data.e,
    assetId: parsed.data.a,
    ip: getClientIp(req.headers),
    userAgent: req.headers.get("user-agent"),
  });
  if (!decision.ok) return back(decision.reason);
  return NextResponse.redirect(decision.url, { status: 302, headers });
}
