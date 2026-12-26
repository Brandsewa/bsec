import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkStorefrontRateLimit,
  evaluateStorefrontAccess,
  RateLimitExceededError,
  saveCartContact,
} from "@bs/domain";
import { server } from "@/server/runtime.ts";
import { CART_COOKIE_NAME, getCookieValue, getRequestHeaders } from "../../cart/route.ts";

const Body = z.object({
  email: z.string().trim().email().max(254),
  phone: z.string().trim().max(30).optional(),
});

/** Saves checkout contact info to the shopper's open cart (cookie only) for abandoned cart recovery. */
export async function POST(req: Request) {
  try {
    const h = await getRequestHeaders(req);
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";

    const { rt } = server();
    const access = await evaluateStorefrontAccess(rt, host, { headers: h });
    if (!access.tenantId) {
      return NextResponse.json({ error: "Store not found" }, { status: 404 });
    }

    try {
      await checkStorefrontRateLimit(rt._db.db, access.tenantId);
    } catch (err: unknown) {
      if (err instanceof RateLimitExceededError) {
        return NextResponse.json({ error: err.message }, { status: 429, headers: { "Retry-After": String(err.retryAfter) } });
      }
      throw err;
    }

    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }

    const token = (await getCookieValue(CART_COOKIE_NAME, req)) || "";
    if (!token) {
      return NextResponse.json({ ok: true });
    }

    const tenantCtx = {
      tenantId: access.tenantId,
      storeStatus: access.mode ?? "live",
      actor: { type: "system" as const },
      roles: ["store_admin"],
      permissions: ["products.read"],
      requestId: crypto.randomUUID(),
    };

    await saveCartContact(rt, tenantCtx, { token, email: parsed.data.email, phone: parsed.data.phone });
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "";
    if (message.startsWith("Bad Request:")) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  }
}
