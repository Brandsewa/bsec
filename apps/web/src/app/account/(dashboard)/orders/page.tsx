import React from "react";
import Link from "next/link";
import { getCustomerOrders } from "@bs/domain";
import { accountContext } from "@/server/customer-session.ts";
import { OrdersTable } from "@/components/account/OrdersTable.tsx";
import { AccountPageHead } from "@/components/account/AccountPageHead.tsx";

const TABS = [
  { id: "all", label: "All", match: () => true },
  { id: "active", label: "In progress", match: (s: string) => !["delivered", "cancelled", "returned", "completed"].includes(s) },
  { id: "delivered", label: "Delivered", match: (s: string) => s === "delivered" || s === "completed" },
  { id: "cancelled", label: "Cancelled", match: (s: string) => s === "cancelled" },
] as const;

export default async function PurchaseHistoryPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await accountContext();
  if (!ctx) return null;
  const orders = await getCustomerOrders(ctx.store.rt._db.db, ctx.store.tenantId, ctx.customer.id);
  const { tab } = await searchParams;
  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  const shown = orders.filter((o) => current.match(o.status));

  if (orders.length === 0) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--muted)] p-6 text-center" data-testid="no-orders">
        <p className="text-sm text-[var(--muted-foreground)]">You have not placed any orders yet.</p>
        <Link href="/collections" className="mt-3 inline-block text-sm font-semibold text-[var(--brand-ink)] hover:opacity-70 transition-opacity">
          Start shopping
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="orders-list">
      <AccountPageHead
        title="Orders"
        description="Everything you have bought here."
        action={
          <div className="min-w-0 max-md:w-full">
          <nav aria-label="Order status" className="bs-account-tabs">
            {TABS.map((t) => (
              <Link key={t.id} href={t.id === "all" ? "/account/orders" : `/account/orders?tab=${t.id}`} aria-current={t.id === current.id ? "page" : undefined}>
                {t.label} ({orders.filter((o) => t.match(o.status)).length})
              </Link>
            ))}
          </nav>
          </div>
        }
      />
      {shown.length === 0 ? <p className="bs-acc-card p-6 text-center text-[var(--muted-foreground)]">Nothing under {current.label}.</p> : <OrdersTable orders={shown} />}
    </div>
  );
}
