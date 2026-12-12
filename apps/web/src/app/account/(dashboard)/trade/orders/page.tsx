import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { listBuyerB2bOrders } from "@bs/domain";
import { tradeContext } from "@/server/b2b.ts";
import { inr, STAGE_TEXT } from "@/components/account/b2b/shared.ts";
import { LocalTime } from "@/components/account/LocalTime.tsx";

export const metadata: Metadata = { title: "Purchase orders", robots: { index: false, follow: false } };

export default async function TradeOrdersPage() {
  const ctx = await tradeContext();
  if (!ctx) return null;
  const orders = await listBuyerB2bOrders(ctx.rt, ctx.tenantId, ctx.buyer);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Purchase orders</h1>
        <Link href="/account/trade" className="text-sm font-semibold underline">New purchase order</Link>
      </div>
      {orders.length === 0 ? <p className="text-sm text-[var(--muted-foreground)]">No purchase orders yet.</p> : null}
      <ul className="space-y-2">
        {orders.map((o) => (
          <li key={o.id}>
            <Link href={`/account/trade/orders/${o.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] p-3 text-sm hover:bg-[var(--muted)]">
              <span>
                <span className="block font-semibold">{o.number}{o.buyerPoNumber ? ` · PO ${o.buyerPoNumber}` : ""}</span>
                <span className="text-[var(--muted-foreground)]"><LocalTime iso={o.createdAt} /></span>
              </span>
              <span className="text-right">
                <span className="block font-medium">{STAGE_TEXT[o.stage]}</span>
                <span className="tabular-nums">{inr(o.grandTotal)}{o.dueNow > 0 ? ` · ${inr(o.dueNow)} due now` : ""}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
