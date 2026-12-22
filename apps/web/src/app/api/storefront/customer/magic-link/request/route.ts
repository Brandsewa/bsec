import { NextResponse } from "next/server";
import { z } from "zod";
import { evaluateStorefrontAccess, getClientIp, RateLimitExceededError, requestCustomerMagicLink } from "@bs/domain";
import { server } from "@/server/runtime.ts";
import { getRequestHeaders, sameOrigin } from "@/server/customer-session.ts";

const Schema = z.object({ email: z.string().email() });
const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(req: Request) {
  try {
    if (!sameOrigin(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const h = await getRequestHeaders(req);
    const { rt } = server();
    const access = await evaluateStorefrontAccess(rt, h.get("x-forwarded-host") ?? h.get("host") ?? "localhost", { headers: h });
    if (!access.tenantId) return NextResponse.json({ error: "Store not found" }, { status: 404 });
    const parsed = Schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "A valid email address is required" }, { status: 400, headers: NO_STORE });
    await requestCustomerMagicLink(rt._db.db, access.tenantId, parsed.data.email, { ip: getClientIp(req.headers) });
    // The same answer whether or not the address has an account.
    return NextResponse.json({ success: true }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof RateLimitExceededError) return NextResponse.json({ error: err.message }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(err.retryAfter) } });
    return NextResponse.json({ error: "Could not send a sign-in link. Please use your password." }, { status: 400, headers: NO_STORE });
  }
}
