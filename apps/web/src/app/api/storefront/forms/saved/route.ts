import { NextResponse } from "next/server";
import { z } from "zod";
import { checkStorefrontRateLimit, getClientIp, submitSavedForm } from "@bs/domain";
import { errorResponse, resolveStore, sameOrigin } from "@/server/customer-session.ts";

const Body = z.object({
  handle: z.string().min(1).max(60),
  name: z.string().max(120).nullish(),
  email: z.string().min(3).max(254),
  phone: z.string().max(40).nullish(),
  choice: z.string().max(1300).nullish(),
  message: z.string().max(4000).nullish(),
  honeypot: z.string().max(200).nullish(),
});

/**
 * A submission of a saved form (docs/FORMS-LIBRARY-PLAN.md). Only the visitor's answers come in: which fields exist, which are
 * required, the recipient, the newsletter and the download all come from the saved form on the server.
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
      name: d.name ?? undefined,
      email: d.email,
      phone: d.phone ?? undefined,
      choice: d.choice ?? undefined,
      message: d.message ?? undefined,
      honeypot: d.honeypot ?? undefined,
      ip: getClientIp(req.headers),
    });
    return NextResponse.json(res);
  } catch (err) {
    return errorResponse(err, "Could not send your message right now");
  }
}
