import { NextResponse } from "next/server";
import { checkStorefrontRateLimit, unsubscribeFromRecovery } from "@bs/domain";
import { errorResponse, resolveStore, sameOrigin } from "@/server/customer-session.ts";

/** Stops cart reminders (ADR-074). A plain POST, so it also serves a mail app's one-click unsubscribe. Safe to repeat. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    if (!sameOrigin(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const { token } = await params;
    const store = await resolveStore(req);
    if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404 });
    await checkStorefrontRateLimit(store.rt._db.db, store.tenantId);

    const ok = await unsubscribeFromRecovery(store.rt._db.db, store.tenantId, token);
    if (!ok) return NextResponse.json({ error: "This link is not valid any more" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (err) {
    return errorResponse(err, "Could not stop the reminders right now");
  }
}
