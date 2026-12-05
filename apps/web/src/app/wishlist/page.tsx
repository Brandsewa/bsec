import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WishlistView } from "@/components/wishlist/WishlistView.tsx";
import { wishlistPageContext, wishlistTitle } from "@/server/wishlist-page.ts";

export async function generateMetadata(): Promise<Metadata> {
  const ctx = await wishlistPageContext().catch(() => null);
  return { title: ctx ? wishlistTitle(ctx.settings) : "Wishlist", robots: { index: false, follow: false } };
}

export default async function WishlistPage() {
  const ctx = await wishlistPageContext();
  if (!ctx) notFound();
  const title = wishlistTitle(ctx.settings);
  return (
    <div className="bs-site-w mx-auto px-4 py-8">
      <h1 className="mb-6 text-2xl font-semibold">{title}</h1>
      <WishlistView label={title} sharing={ctx.settings.sharing} />
    </div>
  );
}
