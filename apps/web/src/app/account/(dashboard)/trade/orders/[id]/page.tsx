import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getBuyerB2bOrder } from "@bs/domain";
import { orderAddresses, tradeContext } from "@/server/b2b.ts";
import { cardClass, inr, smallButtonClass, STAGE_TEXT } from "@/components/account/b2b/shared.ts";
import { TradeOrderActions } from "@/components/account/b2b/TradeOrderActions.tsx";
import { DraftActions } from "@/components/account/b2b/DraftActions.tsx";
import { OrderConversation } from "@/components/account/b2b/OrderConversation.tsx";

const METHOD: Record<string, string> = { online: "Online", bank_transfer: "Bank transfer", cash: "Cash", cheque: "Cheque", other: "Other", refund: "Refund to you" };
const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SAID = { message: "", change: "asked for a change", note: "added a note", decline: "declined", cancel: "cancelled the order" } as const;
const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export const metadata: Metadata = { title: "Sales order", robots: { index: false, follow: false } };

export default async function TradeOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await tradeContext();
  if (!ctx) return null;
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const order = await getBuyerB2bOrder(ctx.rt, ctx.tenantId, ctx.buyer, id).catch((err: unknown) => {
    if (err instanceof Error && err.message.startsWith("Not Found")) notFound();
    throw err;
  });
  const addresses = order.stage === "draft" ? await orderAddresses(ctx) : null;
  const total = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-6 ${strong ? "font-semibold" : ""}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
  const note =
    order.stage === "draft" ? "Saved as a draft. The seller has not seen it."
    : order.stage === "po_submitted" ? "Waiting for the seller to send your sales order."
    : order.stage === "change_requested" ? "Waiting for the seller to answer your change request."
    : order.stage === "declined" ? "This order was declined."
    : order.stage === "cancelled" ? "This order was cancelled."
    : order.stage === "expired" ? "This sales order has expired. Ask the seller to send it again."
    : `Payment: ${order.termsText}${order.stage === "so_sent" && order.validUntil ? `. Valid until ${date(order.validUntil)}` : ""}`;
  const ship = order.shippingAddress as Record<string, string | undefined>;
  const messages = order.messages.map((m) => ({ id: m.id, who: m.author === "buyer" ? m.authorName || "You" : m.authorName || "Seller", what: SAID[m.kind], when: time(m.createdAt), at: m.createdAt, body: m.body }));
  const download = (href: string, label: string) => (
    <a href={href} className={`${smallButtonClass} inline-block shrink-0`} download>
      {label}
    </a>
  );

  return (
    <div className="space-y-4">
      <Link href={`/account/trade?tab=${order.orderId ? "orders" : "purchase-orders"}`} className="text-sm underline">{order.orderId ? "All orders" : "All purchase orders"}</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">{order.priced ? "Sales order" : "Purchase order"} {order.stage === "draft" ? "(draft)" : order.number}</h1>
          <p className="text-sm font-medium">{STAGE_TEXT[order.stage]}{order.buyerPoNumber ? ` · Your PO ${order.buyerPoNumber}` : ""}</p>
        </div>
        <div className="flex max-w-md flex-col items-start gap-2 sm:items-end sm:text-right">
          <p className="text-sm text-[var(--muted-foreground)]">{note}</p>
          {order.priced ? download(`/api/storefront/b2b/orders/${order.id}/pdf`, "Download sales order (PDF)") : null}
          {order.stage !== "draft" ? download(`/api/storefront/b2b/orders/${order.id}/pdf?type=po`, "Download purchase order (PDF)") : null}
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-4">
          <section className={cardClass} aria-label="Items">
            <ul className="divide-y divide-[var(--border)] text-sm">
              {order.lines.filter((l) => l.quantity > 0 || l.requestedQty > 0).map((l) => (
                <li key={l.id} className="flex justify-between gap-3 py-3 first:pt-0">
                  <span className="min-w-0">
                    {l.productTitle}{l.variantTitle && !/^Default( Title)?$/.test(l.variantTitle) ? ` (${l.variantTitle})` : ""}
                    <span className="block text-[var(--muted-foreground)]">
                      {l.quantity} × {inr(l.unitPrice)}
                      {l.quantity !== l.requestedQty ? ` · you asked for ${l.requestedQty}` : ""}
                      {l.unitPrice !== l.listUnitPrice ? ` · was ${inr(l.listUnitPrice)}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums">{inr(l.quantity * l.unitPrice)}</span>
                </li>
              ))}
            </ul>
            <dl className="ml-auto w-full max-w-sm space-y-1.5 border-t border-[var(--border)] pt-3 text-sm">
              {order.priced ? (
                <>
                  {total("Goods", inr(order.subtotal))}
                  {order.shippingAmount > 0 ? total("Shipping", inr(order.shippingAmount)) : null}
                  {order.packagingAmount > 0 ? total("Packaging", inr(order.packagingAmount)) : null}
                  {order.otherAmount > 0 ? total(order.otherLabel ?? "Other charge", inr(order.otherAmount)) : null}
                  {order.taxTotal > 0 && !order.taxIncluded ? total("GST", inr(order.taxTotal)) : null}
                  {total("Total", inr(order.grandTotal), true)}
                  {order.taxTotal > 0 && order.taxIncluded ? total("Includes GST of", inr(order.taxTotal)) : null}
                  {order.money.deducted > 0 ? total("Claim credit", `-${inr(order.money.deducted)}`) : null}
                  {order.money.verified !== 0 ? total("Paid and confirmed", inr(order.money.verified)) : null}
                  {order.money.submitted > 0 ? total("Waiting for seller to check", inr(order.money.submitted)) : null}
                  {order.money.verified > 0 || order.money.submitted > 0 ? total("Still to pay", inr(order.money.owed), true) : null}
                  {order.money.refundDue > 0 ? total("Due back to you", inr(order.money.refundDue), true) : null}
                </>
              ) : (
                total("Goods, before charges and tax", inr(order.grandTotal), true)
              )}
            </dl>
            {order.balanceDueOn && order.money.owed > 0 ? <p className="mt-2 text-right text-sm">{order.overdue ? "Overdue since" : "Balance due"} {date(order.balanceDueOn)}</p> : null}
          </section>

          {order.receivedAt || (order.delivery && (order.delivery.awb || order.delivery.deliveredAt)) ? (
            <section className={`${cardClass} space-y-1 text-sm`} aria-label="Delivery">
              <h2 className="text-base font-semibold">Delivery</h2>
              {order.delivery && (order.delivery.awb || order.delivery.deliveredAt) ? (
                <p>
                  {order.delivery.deliveredAt ? `Delivered ${date(order.delivery.deliveredAt)}. ` : "On its way. "}
                  {order.delivery.awb ? `${order.delivery.carrier ?? "Courier"} ${order.delivery.awb}. ` : ""}
                  {order.delivery.trackingUrl ? <a href={order.delivery.trackingUrl} className="underline" rel="noopener noreferrer" target="_blank">Track</a> : null}
                </p>
              ) : null}
              {order.receivedAt ? <p>You confirmed receipt on {date(order.receivedAt)}.</p> : null}
            </section>
          ) : null}

          {order.documents.length > 0 ? (
            <section className={cardClass}>
              <h2 className="mb-2 text-base font-semibold">Invoices</h2>
              <ul className="divide-y divide-[var(--border)] text-sm">
                {order.documents.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                    <span>{d.type === "credit_note" ? "Credit note" : "Tax invoice"} {d.number}</span>
                    {download(`/api/storefront/b2b/documents/${d.id}`, "Download")}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {order.payments.length > 0 ? (
            <section className={cardClass}>
              <h2 className="mb-2 text-base font-semibold">Payments</h2>
              <ul className="divide-y divide-[var(--border)] text-sm">
                {order.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                    <span className="min-w-0">
                      <span className="tabular-nums">{inr(p.amount)}</span> · {METHOD[p.method] ?? p.method} · {date(p.createdAt)} · {p.status === "verified" ? "Confirmed" : p.status === "rejected" ? "Not accepted" : "Waiting for seller"}
                      {p.rejectReason ? <span className="block">{p.rejectReason}</span> : null}
                    </span>
                    {p.voucherNumber ? download(`/api/storefront/b2b/vouchers/${p.id}/pdf`, `${p.method === "refund" ? "Refund" : "Receipt"} voucher ${p.voucherNumber}`) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {order.claims.length > 0 ? (
            <section className={cardClass}>
              <h2 className="mb-2 text-base font-semibold">Your claims</h2>
              <ul className="divide-y divide-[var(--border)] text-sm">
                {order.claims.map((c) => (
                  <li key={c.id} className="py-2 first:pt-0 last:pb-0">
                    {inr(c.amount)} · {c.status === "open" ? "Waiting for seller" : c.status === "rejected" ? "Not accepted" : `Accepted ${inr(c.acceptedAmount)}`}
                    <span className="block text-[var(--muted-foreground)]">{c.note}</span>
                    {c.decisionNote ? <span className="block">Seller: {c.decisionNote}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {addresses ? (
            <DraftActions id={order.id} {...addresses} />
          ) : (
            <TradeOrderActions
              id={order.id}
              stage={order.stage}
              version={order.version}
              advancePercent={order.advancePercent}
              dueNow={order.money.dueNow}
              left={Math.max(0, order.money.owed - order.money.submitted - order.money.openClaim)}
              dueOn={order.balanceDueOn ? date(order.balanceDueOn) : null}
              canPayOnline={order.canPayOnline}
              allowBank={order.allowBankTransfer}
              bankDetails={order.bankDetails}
              canClaim={order.canClaim}
              canConfirmReceipt={order.canConfirmReceipt}
              claimable={order.claimable}
            />
          )}
        </div>

        <div className="min-w-0 space-y-4">
          {ship.addressLine1 ? (
            <section className={cardClass}>
              <h2 className="mb-2 text-base font-semibold">Deliver to</h2>
              <address className="text-sm break-words not-italic">
                {ship.companyName ? <span className="block font-medium">{ship.companyName}</span> : null}
                <span className="block font-medium">{ship.fullName}</span>
                <span className="block">{[ship.addressLine1, ship.addressLine2].filter(Boolean).join(", ")}</span>
                <span className="block">{[ship.city, ship.state, ship.pincode].filter(Boolean).join(", ")}</span>
                <span className="block">{ship.phone}</span>
              </address>
            </section>
          ) : null}
          {order.stage === "draft" ? null : <OrderConversation orderId={order.id} messages={messages} />}
        </div>
      </div>
    </div>
  );
}
