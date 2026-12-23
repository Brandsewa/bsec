import { NextResponse } from "next/server";
import { z } from "zod";
import { evaluateStorefrontAccess, getClientIp, RateLimitExceededError, signInWithCustomerCode } from "@bs/domain";
import { server } from "@/server/runtime.ts";
import { customerCookie, getRequestHeaders, sameOrigin } from "@/server/customer-session.ts";

const Schema = z.object({ email: z.string().email(), code: z.string().regex(/^\d{6}$/) });
const NO_STORE = { "Cache-Control": "no-store" };
const WRONG = "That code is wrong or has expired";

export async function POST(req: Request) {
  try {
    if (!sameOrigin(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const h = await getRequestHeaders(req);
    const { rt } = server();
    const access = await evaluateStorefrontAccess(rt, h.get("x-forwarded-host") ?? h.get("host") ?? "localhost", { headers: h });
    if (!access.tenantId) return NextResponse.json({ error: "Store not found" }, { status: 404 });
    const parsed = Schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: WRONG }, { status: 400, headers: NO_STORE });
    const { token } = await signInWithCustomerCode(rt._db.db, access.tenantId, parsed.data, { ip: getClientIp(req.headers), userAgent: h.get("user-agent") ?? undefined });
    const response = NextResponse.json({ success: true }, { headers: NO_STORE });
    response.cookies.set(customerCookie(token));
    return response;
  } catch (err) {
    if (err instanceof RateLimitExceededError) return NextResponse.json({ error: err.message }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(err.retryAfter) } });
    return NextResponse.json({ error: WRONG }, { status: 400, headers: NO_STORE });
  }
}
