import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { getB2bCatalog } from "@bs/domain";
import { tradeContext } from "@/server/b2b.ts";
import { TradeOrderForm } from "@/components/account/b2b/TradeOrderForm.tsx";

export const metadata: Metadata = { title: "Trade ordering", robots: { index: false, follow: false } };

export default async function TradePage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const ctx = await tradeContext();
  if (!ctx) return null;
  const { q, page } = await searchParams;
  const catalog = await getB2bCatalog(ctx.rt, ctx.tenantId, ctx.buyer, { q: q?.slice(0, 100), page: Number(page) || 1 });
  const pageLink = (n: number) => `/account/trade?${new URLSearchParams({ ...(q ? { q } : {}), page: String(n) })}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Trade ordering</h1>
          <p className="text-sm text-[var(--muted-foreground)]">Your prices for {ctx.buyer.company.name}.</p>
        </div>
        <div className="flex flex-wrap gap-4 text-sm font-semibold">
          <Link href="/account/trade/orders" className="underline">Your purchase orders</Link>
          <Link href="/account/trade/statement" className="underline">Statement</Link>
          <Link href="/products/all" className="underline">Shop the store at your prices</Link>
        </div>
      </div>
      <form action="/account/trade" role="search" className="flex gap-2">
        <input type="search" name="q" defaultValue={q ?? ""} aria-label="Search products" placeholder="Search by product or SKU" className="w-full max-w-sm rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm" />
        <button type="submit" className="rounded-md border border-[var(--border)] px-4 py-2 text-sm font-medium">Search</button>
      </form>
      {catalog.items.length === 0 ? <p className="text-sm text-[var(--muted-foreground)]">No products found.</p> : null}
      <TradeOrderForm items={catalog.items} storeKey={ctx.tenantId} needsAddress={!ctx.buyer.company.shippingAddress} />
      {catalog.total > catalog.pageSize ? (
        <nav aria-label="Pages" className="flex gap-4 text-sm font-semibold">
          {catalog.page > 1 ? <Link href={pageLink(catalog.page - 1)}>Previous</Link> : null}
          {catalog.page * catalog.pageSize < catalog.total ? <Link href={pageLink(catalog.page + 1)}>Next</Link> : null}
        </nav>
      ) : null}
    </div>
  );
}
