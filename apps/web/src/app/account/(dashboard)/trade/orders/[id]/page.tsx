import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getBuyerB2bOrder } from "@bs/domain";
import { orderAddresses, tradeContext } from "@/server/b2b.ts";
import { inr, smallButtonClass, STAGE_TEXT } from "@/components/account/b2b/shared.ts";
import { AccountSection } from "@/components/account/AccountSection.tsx";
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
    <div className={`flex justify-between gap-6 ${strong ? "font-semibold text-[var(--foreground)]" : "text-[var(--muted-foreground)]"}`}>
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

  const lines = order.lines.filter((l) => l.quantity > 0 || l.requestedQty > 0);
  const stageTone =
    order.stage === "cancelled" || order.stage === "declined" || order.stage === "expired" ? "bg-red-50 text-red-700"
    : order.stage === "confirmed" || order.stage === "dispatched" || order.stage === "delivered" || order.stage === "closed" ? "bg-green-50 text-green-700"
    : "bg-amber-50 text-amber-800";

  return (
    <div className="space-y-3">
      <Link href={`/account/trade?tab=${order.orderId ? "orders" : "purchase-orders"}`} className="inline-block text-[12.5px] font-medium text-[var(--brand-ink)] hover:opacity-70">
        ← {order.orderId ? "All orders" : "All purchase orders"}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{order.priced ? "Sales order" : "Purchase order"} {order.stage === "draft" ? "(draft)" : order.number}</h1>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${stageTone}`}>{STAGE_TEXT[order.stage]}</span>
          </div>
          <p className="text-[12.5px] text-[var(--muted-foreground)]">
            {order.buyerPoNumber ? `Your PO ${order.buyerPoNumber} · ` : ""}
            {note}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {order.priced ? download(`/api/storefront/b2b/orders/${order.id}/pdf`, "Sales order PDF") : null}
          {order.stage !== "draft" ? download(`/api/storefront/b2b/orders/${order.id}/pdf?type=po`, "Purchase order PDF") : null}
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_16rem] xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-3">
          <AccountSection title={`Items (${lines.length})`} label="Items" flush>
            <ul className="divide-y divide-[var(--border)] text-[12.5px]">
              {lines.map((l) => (
                <li key={l.id} className="flex items-start justify-between gap-3 px-3.5 py-2">
                  <span className="min-w-0">
                    <span className="block font-medium break-words">
                      {l.productTitle}{l.variantTitle && !/^Default( Title)?$/.test(l.variantTitle) ? ` (${l.variantTitle})` : ""}
                    </span>
                    <span className="block text-[var(--muted-foreground)]">
                      {l.quantity} × {inr(l.unitPrice)}
                      {l.quantity !== l.requestedQty ? ` · you asked for ${l.requestedQty}` : ""}
                      {l.unitPrice !== l.listUnitPrice ? ` · was ${inr(l.listUnitPrice)}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">{inr(l.quantity * l.unitPrice)}</span>
                </li>
              ))}
            </ul>
            <dl className="ml-auto w-full max-w-xs space-y-1 border-t border-[var(--border)] px-3.5 py-3 text-[12.5px]">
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
              {order.balanceDueOn && order.money.owed > 0 ? <p className="pt-1 text-right">{order.overdue ? "Overdue since" : "Balance due"} {date(order.balanceDueOn)}</p> : null}
            </dl>
          </AccountSection>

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

          {order.payments.length > 0 ? (
            <AccountSection title="Payments" flush>
              <ul className="divide-y divide-[var(--border)] text-[12.5px]">
                {order.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
                    <span className="min-w-0">
                      <span className="block font-medium tabular-nums">{inr(p.amount)}</span>
                      <span className="block text-[var(--muted-foreground)]">
                        {METHOD[p.method] ?? p.method} · {date(p.createdAt)} · {p.status === "verified" ? "Confirmed" : p.status === "rejected" ? "Not accepted" : "Waiting for seller"}
                      </span>
                      {p.rejectReason ? <span className="block text-red-700">{p.rejectReason}</span> : null}
                    </span>
                    {p.voucherNumber ? download(`/api/storefront/b2b/vouchers/${p.id}/pdf`, `${p.method === "refund" ? "Refund" : "Receipt"} ${p.voucherNumber}`) : null}
                  </li>
                ))}
              </ul>
            </AccountSection>
          ) : null}

          {order.documents.length > 0 ? (
            <AccountSection title="Invoices" flush>
              <ul className="divide-y divide-[var(--border)] text-[12.5px]">
                {order.documents.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
                    <span className="min-w-0 break-words">{d.type === "credit_note" ? "Credit note" : "Tax invoice"} {d.number}</span>
                    {download(`/api/storefront/b2b/documents/${d.id}`, "Download")}
                  </li>
                ))}
              </ul>
            </AccountSection>
          ) : null}

          {order.claims.length > 0 ? (
            <AccountSection title="Your claims" flush>
              <ul className="divide-y divide-[var(--border)] text-[12.5px]">
                {order.claims.map((c) => (
                  <li key={c.id} className="px-3.5 py-2">
                    {inr(c.amount)} · {c.status === "open" ? "Waiting for seller" : c.status === "rejected" ? "Not accepted" : `Accepted ${inr(c.acceptedAmount)}`}
                    <span className="block text-[var(--muted-foreground)]">{c.note}</span>
                    {c.decisionNote ? <span className="block">Seller: {c.decisionNote}</span> : null}
                  </li>
                ))}
              </ul>
            </AccountSection>
          ) : null}
        </div>

        <div className="min-w-0 space-y-3">
          {order.receivedAt || (order.delivery && (order.delivery.awb || order.delivery.deliveredAt)) ? (
            <AccountSection title="Delivery">
              <div className="space-y-1 text-[12.5px]">
                {order.delivery && (order.delivery.awb || order.delivery.deliveredAt) ? (
                  <p>
                    {order.delivery.deliveredAt ? `Delivered ${date(order.delivery.deliveredAt)}. ` : "On its way. "}
                    {order.delivery.awb ? `${order.delivery.carrier ?? "Courier"} ${order.delivery.awb}. ` : ""}
                    {order.delivery.trackingUrl ? <a href={order.delivery.trackingUrl} className="underline" rel="noopener noreferrer" target="_blank">Track</a> : null}
                  </p>
                ) : null}
                {order.receivedAt ? <p>You confirmed receipt on {date(order.receivedAt)}.</p> : null}
              </div>
            </AccountSection>
          ) : null}
          {ship.addressLine1 ? (
            <AccountSection title="Deliver to">
              <address className="text-[12.5px] break-words not-italic">
                {ship.companyName ? <span className="block font-medium">{ship.companyName}</span> : null}
                <span className="block font-medium">{ship.fullName}</span>
                <span className="block">{[ship.addressLine1, ship.addressLine2].filter(Boolean).join(", ")}</span>
                <span className="block">{[ship.city, ship.state, ship.pincode].filter(Boolean).join(", ")}</span>
                <span className="block">{ship.phone}</span>
              </address>
            </AccountSection>
          ) : null}
          {order.stage === "draft" ? null : <OrderConversation orderId={order.id} messages={messages} />}
        </div>
      </div>
    </div>
  );
}
