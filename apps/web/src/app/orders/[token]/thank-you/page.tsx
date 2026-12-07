import React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buildPurchaseEvent, evaluateStorefrontAccess, getOrderByActionToken, listOrderDeliveryContent, orderHasDigitalItems, type PolicyBlock } from "@bs/domain";
import { ShopEvent } from "@/components/analytics/ShopEvent.tsx";
import { server } from "@/server/runtime.ts";
import { getCachedDefaultPages } from "@/server/cached-storefront.ts";
import { describeOrderStatus, describePayment } from "@/components/orders/order-labels.ts";
import { StatusBadge, Money, Button } from "@bs/ui";
import { PayNowButton } from "@/components/orders/PayNowButton.tsx";
import { RichBlocks } from "@/components/storefront/RichBlocks.tsx";
import { AutoContinue } from "@/components/orders/AutoContinue.tsx";
import { CreateAccountCard } from "@/components/orders/CreateAccountCard.tsx";

interface ThankYouPageProps {
  params: Promise<{ token: string }>;
}

export const metadata: Metadata = {
  title: "Thank You for Your Order",
  description: "Order confirmation",
  robots: { index: false, follow: false },
};

export default async function ThankYouPage({ params }: ThankYouPageProps) {
  const { token } = await params;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";

  const { rt } = server();
  const access = await evaluateStorefrontAccess(rt, host, { headers: h });
  if (!access.tenantId) notFound();

  const order = await getOrderByActionToken(rt._db.db, access.tenantId, token);
  if (!order) notFound();

  const hasDigital = await orderHasDigitalItems(rt, access.tenantId, order.id);
  // The merchant's own messages and links, shown right here once the order is paid (files and keys stay behind the sign-in).
  const delivered = hasDigital && order.paymentStatus === "paid" && order.status !== "cancelled" ? await listOrderDeliveryContent(rt._db.db, access.tenantId, order.id) : [];
  const deliveredAssets = delivered.flatMap((d) => d.assets.map((a) => ({ ...a, product: d.productTitle })));
  const redirectLink = deliveredAssets.find((a) => a.kind === "link" && a.linkMode === "redirect" && a.url);
  const copy = (await getCachedDefaultPages(access.tenantId)).orderSuccess;
  const status = describeOrderStatus(order.status);
  const cancelled = order.status === "cancelled";
  const statusToneMap: Record<"good" | "bad" | "neutral", "success" | "destructive" | "neutral"> = {
    good: "success",
    bad: "destructive",
    neutral: "neutral",
  };

  return (
    <div className="bs-skin mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8 text-center">
      <ShopEvent tenantId={access.tenantId} build={() => buildPurchaseEvent(order)} />
      <div
        className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full mb-6 ${
          cancelled ? "bg-rose-100 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400" : "bg-emerald-100 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"
        }`}
      >
        <svg className="h-10 w-10" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
          <path strokeLinecap="round" strokeLinejoin="round" d={cancelled ? "M6 18L18 6M6 6l12 12" : "M5 13l4 4L19 7"} />
        </svg>
      </div>

      <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
        {cancelled ? "This order was cancelled" : copy.heading}
      </h1>

      <p className="mt-3 text-base text-muted-foreground">
        {cancelled
          ? "No payment is due for this order."
          : copy.message.replaceAll("{email}", order.email)}
      </p>

      <div className="mt-8 rounded-xl border border-border bg-card p-6 text-left shadow-sm">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-4">Order Details</h2>
        <div className="space-y-3 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Order number:</span>
            <span className="font-mono font-bold text-foreground" data-testid="order-number">{order.number}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Status:</span>
            <StatusBadge tone={statusToneMap[status.tone]}>
              {status.label}
            </StatusBadge>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Payment:</span>
            <span className="font-medium text-foreground">{cancelled ? "No payment due" : describePayment(order.paymentStatus)}</span>
          </div>
          {(order.discountTotal ?? 0) > 0 && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Discount:</span>
              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                −<Money paise={order.discountTotal ?? 0} currency={order.currency} />
              </span>
            </div>
          )}
          {order.shipsOn && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Estimated dispatch:</span>
              <span className="font-semibold text-amber-700 dark:text-amber-400">
                {order.shipsOn >= new Date().toISOString().slice(0, 10)
                  ? `Ships on or after ${new Date(`${order.shipsOn}T00:00:00`).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}`
                  : "Ships soon"}
              </span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-muted-foreground">Total:</span>
            <span className="font-bold text-foreground"><Money paise={order.grandTotal} currency={order.currency} /></span>
          </div>
        </div>

        <div className="mt-5 divide-y divide-border border-t border-border">
          {order.items.map((item) => (
            <div key={item.id} className="flex justify-between items-center py-2.5 text-sm">
              <span className="text-foreground flex items-center gap-1.5 flex-wrap">
                {item.productTitle}
                {item.variantTitle && item.variantTitle !== "Default" ? ` (${item.variantTitle})` : ""} × {item.quantity}
                {item.shipsOn ? (
                  <span className="inline-flex items-center rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
                    Pre-order
                  </span>
                ) : null}
              </span>
              <span className="text-muted-foreground"><Money paise={item.total} currency={order.currency} /></span>
            </div>
          ))}
        </div>

        {order.policySnapshot?.text ? (
          <div className="mt-5 border-t border-border pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
              {order.policySnapshot.marketName ? `${order.policySnapshot.marketName} Policy` : "Return & Cancellation Policy"}
            </h3>
            <p className="text-xs text-muted-foreground whitespace-pre-line">
              {order.policySnapshot.text}
            </p>
          </div>
        ) : null}
      </div>

      {order.paymentStatus === "pending" && !cancelled ? (
        <div className="mt-6 rounded-xl border border-border bg-card p-5 text-center">
          <p className="text-sm text-muted-foreground">Your payment has not been completed yet. Your order is held for you until it is paid.</p>
          <PayNowButton orderToken={token} />
        </div>
      ) : null}

      {hasDigital && order.paymentStatus === "paid" && !cancelled ? (
        <div className="mt-6 rounded-xl border border-border bg-card p-5 text-center">
          <p className="text-sm text-muted-foreground">Your digital items are ready in your account. We also emailed you a link.</p>
          <Link href="/account/downloads" className="mt-3 inline-block">
            <Button variant="primary">Go to my downloads</Button>
          </Link>
        </div>
      ) : null}

      {deliveredAssets.length > 0 ? (
        <div className="mt-6 space-y-4 rounded-xl border border-border bg-card p-5 text-left" data-testid="digital-delivery-content">
          {deliveredAssets.map((a) => (
            <div key={a.id}>
              {a.kind === "message" ? (
                <>
                  <p className="text-sm font-semibold text-foreground">{a.name}</p>
                  {a.bodyRich && a.bodyRich.blocks.length > 0 ? (
                    <div className="text-sm [&_a]:text-primary [&_p]:my-2">
                      <RichBlocks blocks={a.bodyRich.blocks as PolicyBlock[]} />
                    </div>
                  ) : (
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{a.body}</p>
                  )}
                </>
              ) : a.url ? (
                <a href={a.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-block">
                  <Button variant={a.linkMode === "redirect" ? "primary" : "outline"}>{a.name}</Button>
                </a>
              ) : null}
            </div>
          ))}
          {redirectLink?.url ? <AutoContinue href={redirectLink.url} label={redirectLink.name} orderToken={token} /> : null}
        </div>
      ) : null}

      {copy.showCreateAccount ? <CreateAccountCard email={order.email} phone={order.phone} /> : null}

      <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
        <Link href={`/o/${token}`}>
          <Button variant="outline">
            View order status
          </Button>
        </Link>
        <Link href="/">
          <Button variant="primary">
            {copy.continueLabel}
          </Button>
        </Link>
      </div>
    </div>
  );
}

