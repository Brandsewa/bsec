import { NextResponse } from "next/server";
import { getB2bBuyer, getBuyerB2bDocument, renderOrderInvoicePdf } from "@bs/domain";
import { currentCustomer, errorResponse, resolveStore } from "@/server/customer-session.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A trade buyer downloads the invoice or credit note of their own company's order (ADR-062). */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await props.params;
    const store = await resolveStore(req);
    const customer = store ? await currentCustomer(store) : null;
    if (!store || !customer || !UUID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const buyer = await getB2bBuyer(store.rt, store.tenantId, customer.id);
    if (!buyer) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const data = await getBuyerB2bDocument(store.rt, store.tenantId, buyer, id);
    const pdf = await renderOrderInvoicePdf(data);
    const name = (data.number ?? "invoice").replace(/[^\w-]+/g, "-");
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}.pdf"`, "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return errorResponse(err, "Could not create the document");
  }
}
