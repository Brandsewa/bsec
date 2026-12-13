import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getBuyerB2bOrder } from "@bs/domain";
import { tradeContext } from "@/server/b2b.ts";
import { inr, STAGE_TEXT } from "@/components/account/b2b/shared.ts";
import { TradeOrderActions } from "@/components/account/b2b/TradeOrderActions.tsx";

const METHOD: Record<string, string> = { online: "Online", bank_transfer: "Bank transfer", cash: "Cash", cheque: "Cheque", other: "Other", refund: "Refund to you" };
const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const total = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-6 ${strong ? "font-semibold" : ""}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );

  return (
    <div className="space-y-4">
      <Link href="/account/trade/orders" className="text-sm underline">All purchase orders</Link>
      <div>
        <h1 className="text-lg font-semibold">{order.priced ? "Sales order" : "Purchase order"} {order.number}</h1>
        {order.priced ? <a href={`/api/storefront/b2b/orders/${order.id}/pdf`} className="text-sm underline">Download sales order (PDF)</a> : null}
        <p className="text-sm font-medium">{STAGE_TEXT[order.stage]}{order.buyerPoNumber ? ` · Your PO ${order.buyerPoNumber}` : ""}</p>
        {order.stage === "so_sent" && order.validUntil ? <p className="text-sm text-[var(--muted-foreground)]">Valid until {date(order.validUntil)}</p> : null}
        {order.priced ? <p className="text-sm">Payment: {order.termsText}</p> : <p className="text-sm text-[var(--muted-foreground)]">Waiting for the seller to send your sales order.</p>}
      </div>
      {order.merchantNote ? <p className="rounded-lg border border-[var(--border)] bg-[var(--muted)] p-3 text-sm">From the seller: {order.merchantNote}</p> : null}
      {order.declineReason ? <p className="rounded-lg border border-[var(--border)] bg-[var(--muted)] p-3 text-sm">Declined: {order.declineReason}</p> : null}

      <section className="rounded-lg border border-[var(--border)] p-4">
        <ul className="divide-y divide-[var(--border)] text-sm">
          {order.lines.filter((l) => l.quantity > 0 || l.requestedQty > 0).map((l) => (
            <li key={l.id} className="flex justify-between gap-3 py-2">
              <span className="min-w-0">
                {l.productTitle}{l.variantTitle && l.variantTitle !== "Default Title" ? ` (${l.variantTitle})` : ""}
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
        <dl className="ml-auto mt-3 max-w-xs space-y-1 text-sm">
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

      {order.receivedAt ? <p className="text-sm">You confirmed receipt on {date(order.receivedAt)}.</p> : null}

      {order.delivery && (order.delivery.awb || order.delivery.deliveredAt) ? (
        <p className="text-sm">
          {order.delivery.deliveredAt ? `Delivered ${date(order.delivery.deliveredAt)}. ` : "On its way. "}
          {order.delivery.awb ? `${order.delivery.carrier ?? "Courier"} ${order.delivery.awb}. ` : ""}
          {order.delivery.trackingUrl ? <a href={order.delivery.trackingUrl} className="underline" rel="noopener noreferrer" target="_blank">Track</a> : null}
        </p>
      ) : null}

      {order.documents.length > 0 ? (
        <section className="rounded-lg border border-[var(--border)] p-4">
          <h2 className="mb-2 text-base font-semibold">Invoices</h2>
          <ul className="space-y-1 text-sm">
            {order.documents.map((d) => (
              <li key={d.id}>
                <a href={`/api/storefront/b2b/documents/${d.id}`} className="underline" download>
                  {d.type === "credit_note" ? "Credit note" : "Tax invoice"} {d.number}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {order.payments.length > 0 ? (
        <section className="rounded-lg border border-[var(--border)] p-4">
          <h2 className="mb-2 text-base font-semibold">Payments</h2>
          <ul className="divide-y divide-[var(--border)] text-sm">
            {order.payments.map((p) => (
              <li key={p.id} className="py-2">
                <span className="tabular-nums">{inr(p.amount)}</span> · {METHOD[p.method] ?? p.method} · {date(p.createdAt)} · {p.status === "verified" ? "Confirmed" : p.status === "rejected" ? "Not accepted" : "Waiting for seller"}
                {p.rejectReason ? <span className="block">{p.rejectReason}</span> : null}
                {p.voucherNumber ? (
                  <a href={`/api/storefront/b2b/vouchers/${p.id}/pdf`} className="block underline">
                    Download {p.method === "refund" ? "refund" : "receipt"} voucher {p.voucherNumber}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {order.claims.length > 0 ? (
        <section className="rounded-lg border border-[var(--border)] p-4">
          <h2 className="mb-2 text-base font-semibold">Your claims</h2>
          <ul className="divide-y divide-[var(--border)] text-sm">
            {order.claims.map((c) => (
              <li key={c.id} className="py-2">
                {inr(c.amount)} · {c.status === "open" ? "Waiting for seller" : c.status === "rejected" ? "Not accepted" : `Accepted ${inr(c.acceptedAmount)}`}
                <span className="block text-[var(--muted-foreground)]">{c.note}</span>
                {c.decisionNote ? <span className="block">Seller: {c.decisionNote}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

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
    </div>
  );
}
