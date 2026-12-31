import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { getBuyerStatement, listBuyerB2bOrders } from "@bs/domain";
import { orderAddresses, tradeContext } from "@/server/b2b.ts";
import { inr, PAGE_SIZES, STAGE_TEXT, tableBoxClass, tableClass, tdClass, thClass } from "@/components/account/b2b/shared.ts";
import { PurchaseOrderDialog } from "@/components/account/b2b/PurchaseOrderDialog.tsx";
import { StatementTable } from "@/components/account/b2b/StatementTable.tsx";
import { RoutePager } from "@/components/account/b2b/TablePager.tsx";

export const metadata: Metadata = { title: "B2B orders", robots: { index: false, follow: false } };

const TABS = [
  { id: "purchase-orders", label: "Purchase orders" },
  { id: "orders", label: "Sales orders" },
  { id: "statement", label: "Statement" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

export default async function B2bPage({ searchParams }: { searchParams: Promise<{ tab?: string; page?: string; size?: string }> }) {
  const ctx = await tradeContext();
  if (!ctx) return null;
  const query = await searchParams;
  const tab: Tab = TABS.find((t) => t.id === query.tab)?.id ?? "purchase-orders";
  const pageSize = PAGE_SIZES.find((n) => String(n) === query.size) ?? 25;
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const account = tab === "statement" ? await getBuyerStatement(ctx.rt, ctx.tenantId, ctx.buyer.company.id) : null;
  const list = tab === "statement" ? null : await listBuyerB2bOrders(ctx.rt, ctx.tenantId, ctx.buyer, { placed: tab === "orders", page, pageSize });
  const addresses = await orderAddresses(ctx);
  const title = tab === "orders" ? "Sales orders" : "Purchase orders";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">B2B orders</h1>
          <p className="text-sm text-[var(--muted-foreground)]">{ctx.buyer.company.name}</p>
        </div>
        <PurchaseOrderDialog {...addresses} />
      </div>
      <nav aria-label="B2B sections" className="bs-account-tabs">
        {TABS.map((t) => (
          <Link key={t.id} href={`/account/trade?tab=${t.id}`} aria-current={tab === t.id ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>

      {account ? (
        <StatementTable entries={account.entries} outstanding={account.outstanding} overdue={account.overdue} creditLimit={account.creditLimit} />
      ) : (
        <div className={tableBoxClass}>
          <ul className="divide-y divide-[var(--border)] text-[12.5px] md:hidden">
            {(list?.items ?? []).map((o) => (
              <li key={o.id}>
                <Link href={`/account/trade/orders/${o.id}`} className="block space-y-0.5 px-3.5 py-2.5">
                  <span className="flex items-start justify-between gap-3">
                    <span className="font-mono font-semibold">{o.number}</span>
                    <span className="shrink-0 font-medium tabular-nums">{inr(o.grandTotal)}</span>
                  </span>
                  <span className="flex items-start justify-between gap-3 text-[var(--muted-foreground)]">
                    <span className="min-w-0">{date(o.createdAt)} · {STAGE_TEXT[o.stage]} · {o.items} items</span>
                    <span className="shrink-0 tabular-nums">{o.dueNow > 0 ? `${inr(o.dueNow)} due` : tab === "orders" && o.owed > 0 ? `Owed ${inr(o.owed)}` : ""}</span>
                  </span>
                </Link>
              </li>
            ))}
            {list && list.items.length === 0 ? (
              <li className="px-3.5 py-8 text-center text-[var(--muted-foreground)]">
                {tab === "orders" ? "No sales orders yet. They appear here once you accept one." : "No purchase orders yet. Create one to get started."}
              </li>
            ) : null}
          </ul>
          <div role="region" aria-label={title} tabIndex={0} className="hidden overflow-x-auto md:block">
            <table className={tableClass}>
              <thead>
                <tr>
                  {["Order", "Date", "Your PO", "Status"].map((h) => <th key={h} scope="col" className={thClass}>{h}</th>)}
                  <th scope="col" className={`${thClass} text-right`}>Due now</th>
                  <th scope="col" className={`${thClass} text-right`}>Items</th>
                  <th scope="col" className={`${thClass} text-right`}>Total</th>
                  {tab === "orders" ? <th scope="col" className={`${thClass} text-right`}>Owed</th> : null}
                </tr>
              </thead>
              <tbody>
                {(list?.items ?? []).map((o) => (
                  <tr key={o.id}>
                    <td className={`${tdClass} whitespace-nowrap`}><Link href={`/account/trade/orders/${o.id}`} className="font-mono font-semibold underline">{o.number}</Link></td>
                    <td className={`${tdClass} whitespace-nowrap`}>{date(o.createdAt)}</td>
                    <td className={tdClass}><span className="block max-w-40 truncate" title={o.buyerPoNumber ?? ""}>{o.buyerPoNumber ?? "—"}</span></td>
                    <td className={`${tdClass} whitespace-nowrap`}>{STAGE_TEXT[o.stage]}</td>
                    <td className={`${tdClass} whitespace-nowrap text-right font-semibold tabular-nums`}>{o.dueNow > 0 ? inr(o.dueNow) : "—"}</td>
                    <td className={`${tdClass} text-right tabular-nums`}>{o.items}</td>
                    <td className={`${tdClass} text-right tabular-nums`}>{inr(o.grandTotal)}</td>
                    {tab === "orders" ? <td className={`${tdClass} text-right tabular-nums`}>{inr(o.owed)}</td> : null}
                  </tr>
                ))}
                {list && list.items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className={`${tdClass} py-8 text-center text-[var(--muted-foreground)]`}>
                      {tab === "orders" ? "No sales orders yet. They appear here once you accept one." : "No purchase orders yet. Create one to get started."}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <RoutePager page={list?.page ?? 1} pageSize={pageSize} total={list?.total ?? 0} path={`/account/trade?tab=${tab}`} />
        </div>
      )}
    </div>
  );
}
