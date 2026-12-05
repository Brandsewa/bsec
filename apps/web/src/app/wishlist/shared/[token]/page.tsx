import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getSharedWishlist } from "@bs/domain";
import { WishlistView } from "@/components/wishlist/WishlistView.tsx";
import { server } from "@/server/runtime.ts";
import { wishlistPageContext, wishlistTitle } from "@/server/wishlist-page.ts";

export const metadata: Metadata = { title: "Shared list", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function SharedWishlistPage({ params }: { params: Promise<{ token: string }> }) {
  const [{ token }, ctx] = await Promise.all([params, wishlistPageContext()]);
  if (!ctx || !ctx.settings.sharing) notFound();
  const items = await getSharedWishlist(server().rt._db.db, ctx.tenantId, token);
  if (!items) notFound();
  return (
    <div className="bs-site-w mx-auto px-4 py-8">
      <h1 className="mb-6 text-2xl font-semibold">A shared {wishlistTitle(ctx.settings).toLowerCase()}</h1>
      <WishlistView label={wishlistTitle(ctx.settings)} shared={items.map((i) => ({ productId: i.productId, variantId: i.variantId ?? null }))} />
    </div>
  );
}
