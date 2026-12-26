import React from "react";
import { getMarketContext } from "@/server/market.ts";
import type { Metadata } from "next";
import { headers, cookies } from "next/headers";
import { buildViewCartEvent, evaluateStorefrontAccess, getFreeShippingThresholdPaise, getOrCreateCart, isStoreGstExempt } from "@bs/domain";
import { forShopper } from "@/server/trade-cart.ts";
import { TradeCartView } from "@/components/account/b2b/TradeCartView.tsx";
import { orderAddresses } from "@/server/b2b.ts";
import type { Address } from "@/components/account/b2b/PurchaseOrderDialog.tsx";
import { server } from "@/server/runtime.ts";
import { CartView, DEFAULT_CART_CONTENTS_OPTIONS } from "@/components/cart/CartView.tsx";
import { ShopEvent } from "@/components/analytics/ShopEvent.tsx";
import { BlockRenderer } from "@/components/blocks/BlockRenderer.tsx";
import { getCachedThemePage } from "@/server/cached-storefront.ts";
import { CART_COOKIE_NAME } from "@/app/api/storefront/cart/route.ts";

export const metadata: Metadata = {
  title: "Shopping Cart",
  description: "View and edit items in your shopping cart.",
  robots: { index: false, follow: false },
};

export default async function CartPage() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";

  const { rt } = server();
  const access = await evaluateStorefrontAccess(rt, host, { headers: h });

  if (!access.tenantId) {
    return (
      <CartView
        cart={{
          id: "",
          token: "",
          currency: "INR",
          items: [],
          itemCount: 0,
          subtotal: 0,
          lastActivityAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
        }}
      />
    );
  }

  const tenantCtx = {
    tenantId: access.tenantId,
    storeStatus: access.mode ?? "live",
    actor: { type: "system" as const },
    roles: ["store_admin"],
    permissions: ["products.read"],
    requestId: crypto.randomUUID(),
  };

  const cookieStore = await cookies();
  const token = cookieStore.get(CART_COOKIE_NAME)?.value;

  const marketCtx = await getMarketContext(access.tenantId);
  const cart = await getOrCreateCart(rt, { ...tenantCtx, priceRegion: marketCtx.region, tradeBuyer: Boolean(marketCtx.trade) }, token, undefined, marketCtx.marketId);

  if (marketCtx.trade) {
    const priced = await forShopper(rt, access.tenantId, marketCtx, cart);
    const named = priced.cart.items.map((i) => ({
      ...i,
      name: i.variant.title === "Default Title" ? i.product.title : `${i.product.title} (${i.variant.title})`,
      digital: priced.digitalItemIds.includes(i.id),
    }));
    const physical = named.filter((i) => !i.digital);
    const buyer = marketCtx.trade;
    const addresses = await orderAddresses({ rt, tenantId: access.tenantId, buyer });
    return (
      <div className="bs-skin">
        <TradeCartView
          minOrderValue={priced.minOrderValue}
          subtotal={physical.reduce((sum, i) => sum + i.lineTotal, 0)}
          digital={named.filter((i) => i.digital).map((i) => ({ id: i.id, name: i.name, slug: i.product.slug, quantity: i.quantity, lineTotal: i.lineTotal }))}
          business={{
            companyName: buyer.company.name,
            companyId: buyer.company.code,
            gstin: buyer.company.gstin,
            buyerName: buyer.name,
            email: buyer.email,
            phone: buyer.phone,
          }}
          billTo={(buyer.company.billingAddress ?? buyer.company.shippingAddress) as Address | null}
          {...addresses}
          lines={physical.map((i) => ({
            id: i.id,
            variantId: i.variantId,
            name: i.name,
            title: i.product.title,
            variant: /^Default( Title)?$/.test(i.variant.title) ? null : i.variant.title,
            slug: i.product.slug,
            image: i.primaryImage?.url ?? null,
            quantity: i.quantity,
            unitPrice: i.unitPriceSnapshot,
            lineTotal: i.lineTotal,
            problem: priced.problems[i.id] ?? null,
            scheme: priced.schemes[i.id] ?? null,
          }))}
        />
      </div>
    );
  }

  const hideGst = await isStoreGstExempt(rt, access.tenantId, cart.marketId);
  const viewCart = <ShopEvent tenantId={access.tenantId} build={() => buildViewCartEvent(cart)} />;

  // The theme's own cart layout, when the store has one; the built-in layout otherwise.
  const template = await getCachedThemePage(access.tenantId, "cart", marketCtx.scope).catch(() => null);
  const freeShippingThresholdPaise = await getFreeShippingThresholdPaise(rt._db.db, access.tenantId).catch(() => null);
  if (!template) {
    // The built-in layout shows the free-shipping progress bar whenever the store has a free-shipping threshold.
    return (
      <div className="bs-skin">
        {viewCart}
        <CartView
          cart={cart}
          hideGst={hideGst}
          options={{ ...DEFAULT_CART_CONTENTS_OPTIONS, showFreeShippingBar: true }}
          freeShippingThresholdPaise={freeShippingThresholdPaise}
        />
      </div>
    );
  }
  return (
    <div className="bs-skin">
      {viewCart}
      <BlockRenderer
        blocks={template.blocks}
        renderData={template.renderData}
        context={{
          currency: marketCtx.currency,
          locale: marketCtx.locale,
          renderCartContents: (options) => <CartView cart={cart} hideGst={hideGst} options={options} freeShippingThresholdPaise={freeShippingThresholdPaise} />,
        }}
      />
    </div>
  );
}
