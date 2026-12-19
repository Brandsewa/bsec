import { NextResponse } from "next/server";
import { z } from "zod";
import { checkStorefrontRateLimit, getClientIp, submitSavedForm } from "@bs/domain";
import { errorResponse, resolveStore, sameOrigin } from "@/server/customer-session.ts";

const Body = z.object({
  handle: z.string().min(1).max(60),
  /** The visitor's answers by element id. */
  values: z.record(z.string().max(60), z.string().max(4500)).refine((v) => Object.keys(v).length <= 60),
  honeypot: z.string().max(200).nullish(),
});

/**
 * A submission of a saved form (docs/FORMS-LIBRARY-PLAN.md). Only the visitor's answers come in: which fields exist, which are
 * required, the recipient, the newsletter and the response all come from the saved form on the server.
 */
export async function POST(req: Request) {
  try {
    if (!sameOrigin(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const store = await resolveStore(req);
    if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404 });
    await checkStorefrontRateLimit(store.rt._db.db, store.tenantId);

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Please check your details and try again." }, { status: 400 });
    const d = parsed.data;
    const res = await submitSavedForm(store.rt, store.tenantId, {
      handle: d.handle,
      values: d.values,
      honeypot: d.honeypot ?? undefined,
      ip: getClientIp(req.headers),
    });
    return NextResponse.json(res);
  } catch (err) {
    return errorResponse(err, "Could not send your message right now");
  }
}
