import React from "react";
import Link from "next/link";
import { getB2bBuyer, getCustomerDashboardStats, getCustomerOrders, listBuyerB2bOrders } from "@bs/domain";
import { Money } from "@bs/ui";
import { accountContext } from "@/server/customer-session.ts";
import { AccountPageHead } from "@/components/account/AccountPageHead.tsx";
import { OrdersTable } from "@/components/account/OrdersTable.tsx";

export default async function AccountDashboardPage() {
  const ctx = await accountContext();
  if (!ctx) return null;
  const { rt, tenantId } = ctx.store;
  const [orders, stats, buyer] = await Promise.all([
    getCustomerOrders(rt._db.db, tenantId, ctx.customer.id),
    getCustomerDashboardStats(rt._db.db, tenantId, ctx.customer.id),
    getB2bBuyer(rt, tenantId, ctx.customer.id).catch(() => null),
  ]);
  // The newest hundred are enough to say what still needs the buyer.
  const trade = buyer ? await listBuyerB2bOrders(rt, tenantId, buyer, { pageSize: 100 }).catch(() => null) : null;
  const owed = trade?.items.reduce((sum, o) => sum + o.owed, 0) ?? 0;
  const toConfirm = trade?.items.filter((o) => o.stage === "so_sent").length ?? 0;
  const currency = orders[0]?.currency ?? "INR";

  const cards: Array<{ label: string; value: React.ReactNode; hint: string; href: string }> = [
    { label: "Active orders", value: stats.active, hint: "Placed and not yet delivered", href: "/account/orders?tab=active" },
    { label: "On the way", value: stats.inTransit, hint: "With the courier", href: "/account/orders?tab=active" },
    { label: "Delivered", value: stats.delivered, hint: "All time", href: "/account/orders?tab=delivered" },
    trade
      ? { label: "B2B amount due", value: <Money paise={owed} currency={currency} />, hint: buyer?.company.name ?? "", href: "/account/trade?tab=statement" }
      : { label: "In return", value: stats.inReturn, hint: "Being sent back", href: "/account/returns" },
  ];
  const attention = [
    ...(toConfirm ? [{ label: "Sales orders to confirm or pay", value: toConfirm, href: "/account/trade?tab=purchase-orders" }] : []),
    { label: "Orders on the way", value: stats.inTransit, href: "/account/orders?tab=active" },
    { label: "Returns open", value: stats.inReturn, href: "/account/returns" },
  ];
  const first = ctx.customer.name?.trim().split(/\s+/)[0];

  return (
    <div className="space-y-4" data-testid="account-dashboard">
      <AccountPageHead
        title={first ? `Welcome back, ${first}` : "Welcome back"}
        description={ctx.customer.email && !/@(customer\.store|phone\.invalid)$/i.test(ctx.customer.email) ? ctx.customer.email : undefined}
        action={
          <Link href="/collections" className="hidden h-8 items-center rounded-md bg-[var(--primary)] md:inline-flex px-3 text-[12.5px] font-medium text-[var(--primary-foreground)]">
            Continue shopping
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {cards.map((c) => (
          <Link key={c.label} href={c.href} className="bs-acc-card flex flex-col overflow-hidden focus-visible:outline-2 focus-visible:outline-[var(--ring)]">
            <span className="px-3.5 py-2 text-[13px] font-semibold text-[var(--foreground)]">{c.label}</span>
            <span className="flex-1 rounded-t-xl border-t border-[var(--acc-line)] px-3.5 py-3">
              <span className="block text-[15px] font-semibold break-all tabular-nums sm:text-lg">{c.value}</span>
              <span className="block text-[11px] leading-snug text-[var(--muted-foreground)]">{c.hint}</span>
            </span>
          </Link>
        ))}
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className="min-w-0">
          <div className="mb-2 flex min-h-8 items-center justify-between">
            <h2 className="text-sm font-semibold">Latest orders</h2>
            {orders.length > 0 ? (
              <Link href="/account/orders" className="text-[12.5px] font-medium text-[var(--brand-ink)] hover:opacity-70">
                View all
              </Link>
            ) : null}
          </div>
          {orders.length === 0 ? (
            <p className="bs-acc-card p-6 text-center text-[var(--muted-foreground)]">You have not placed any orders yet.</p>
          ) : (
            <OrdersTable orders={orders.slice(0, 6)} />
          )}
        </section>
        <section className="min-w-0">
          <h2 className="mb-2 flex min-h-8 items-center text-sm font-semibold">Needs attention</h2>
          <ul className="bs-acc-card divide-y divide-[var(--acc-line)] overflow-hidden">
            {attention.map((a) => (
              <li key={a.label}>
                <Link href={a.href} className="flex min-h-11 items-center justify-between gap-3 px-3.5 text-[12.5px] hover:bg-[var(--acc-page)]">
                  <span>{a.label}</span>
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-6 rounded-full bg-[var(--muted)] px-1.5 py-0.5 text-center text-[11px] font-medium tabular-nums">{a.value}</span>
                    <span aria-hidden className="text-[var(--muted-foreground)]">›</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
