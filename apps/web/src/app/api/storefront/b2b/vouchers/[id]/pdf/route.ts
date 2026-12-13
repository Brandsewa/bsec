import { NextResponse } from "next/server";
import { b2bVoucherPdfForBuyer, getB2bBuyer } from "@bs/domain";
import { currentCustomer, errorResponse, resolveStore } from "@/server/customer-session.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A trade buyer downloads a receipt or refund voucher of their own company (ADR-062). */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await props.params;
    const store = await resolveStore(req);
    const customer = store ? await currentCustomer(store) : null;
    if (!store || !customer || !UUID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const buyer = await getB2bBuyer(store.rt, store.tenantId, customer.id);
    if (!buyer) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const { pdf, number } = await b2bVoucherPdfForBuyer(store.rt, store.tenantId, buyer, id);
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${number.replace(/[^\w-]+/g, "-")}.pdf"`, "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return errorResponse(err, "Could not create the voucher");
  }
}
