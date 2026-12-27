import { AccountPageHead } from "@/components/account/AccountPageHead.tsx";
import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { listCustomerLibrary, type PolicyBlock } from "@bs/domain";
import { RichBlocks } from "@/components/storefront/RichBlocks.tsx";
import { accountContext } from "@/server/customer-session.ts";

export const metadata: Metadata = { title: "My downloads", robots: { index: false, follow: false } };

const NOTICES: Record<string, string> = {
  limit: "You have used all the downloads for that file. Contact the store if you need more.",
  expired: "Your access to that item has ended.",
  revoked: "Access to that item was removed, for example after a refund.",
  rate_limited: "Too many downloads at once. Please wait a minute and try again.",
  not_found: "That download was not found.",
  unavailable: "Downloads are not available right now. Please try again shortly.",
};

function size(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** The buyer's library (ADR-060): everything bought digitally, with downloads left and any licence keys. Server rendered, no script. */
export default async function AccountDownloadsPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const ctx = await accountContext();
  if (!ctx) return null;
  const { notice } = await searchParams;
  const items = await listCustomerLibrary(ctx.store.rt._db.db, ctx.store.tenantId, ctx.customer.id);

  return (
    <div className="space-y-4" data-testid="downloads">
      <AccountPageHead title="Downloads" description="Files from your digital orders." />
      {notice && NOTICES[notice] ? (
        <p role="alert" className="rounded-lg border border-[var(--border)] bg-[var(--muted)] p-3 text-sm">
          {NOTICES[notice]}
        </p>
      ) : null}
      {items.length === 0 ? (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--muted)] p-8 text-center" data-testid="no-downloads">
          <p className="text-sm text-[var(--muted-foreground)]">You have no digital purchases yet. Files you buy appear here as soon as payment is confirmed.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((it) => (
            <li key={it.entitlementId} className="rounded-lg border border-[var(--border)] bg-[var(--muted)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">
                    {it.productTitle}
                    {it.variantTitle && it.variantTitle !== "Default" ? <span className="font-normal text-[var(--muted-foreground)]"> · {it.variantTitle}</span> : null}
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    Order {it.orderNumber} · bought {date(it.grantedAt)}
                    {it.expiresAt ? ` · access until ${date(it.expiresAt)}` : ""}
                  </p>
                </div>
                {it.state !== "active" ? (
                  <span className="rounded-md border border-[var(--border)] px-2 py-0.5 text-xs font-medium">{it.state === "expired" ? "Access ended" : "Access removed"}</span>
                ) : null}
              </div>
              {it.state === "active" ? (
                <ul className="mt-3 space-y-2">
                  {it.assets.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <p className="break-words font-medium">{a.name}</p>
                        {a.kind === "file" ? (
                          <p className="text-xs text-[var(--muted-foreground)]">
                            {a.filename ? `${a.filename} · ` : ""}
                            {size(a.bytes)}
                            {a.downloadsLeft !== null ? ` · ${a.downloadsLeft} download${a.downloadsLeft === 1 ? "" : "s"} left` : ""}
                          </p>
                        ) : null}
                        {a.kind === "message" && a.bodyRich && a.bodyRich.blocks.length > 0 ? (
                          <div className="mt-1 text-[var(--muted-foreground)] [&_a]:underline [&_p]:my-2">
                            <RichBlocks blocks={a.bodyRich.blocks as PolicyBlock[]} />
                          </div>
                        ) : null}
                        {a.kind === "message" && !a.bodyRich && a.body ? <p className="mt-1 whitespace-pre-wrap break-words text-[var(--muted-foreground)]">{a.body}</p> : null}
                        {a.kind === "license" ? (
                          a.licenseKey ? (
                            <code className="mt-1 block select-all whitespace-pre-wrap break-all rounded bg-[var(--muted)] px-2 py-1 text-xs">{a.licenseKey}</code>
                          ) : (
                            <p className="mt-1 text-xs text-[var(--muted-foreground)]">Your key is being prepared. It will appear here and we will email you.</p>
                          )
                        ) : null}
                      </div>
                      {a.kind === "file" ? (
                        a.downloadsLeft === 0 ? (
                          <span className="text-xs text-[var(--muted-foreground)]">Limit reached</span>
                        ) : (
                          <a href={`/api/storefront/digital/download?e=${it.entitlementId}&a=${a.id}`} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--muted)]" rel="nofollow">
                            Download
                          </a>
                        )
                      ) : null}
                      {a.kind === "link" && a.url ? (
                        <a href={a.url} target="_blank" rel="noopener noreferrer nofollow" className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--muted)]">
                          Open link
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-[var(--muted-foreground)]">
        Need help? <Link href="/account/orders" className="underline">See your orders</Link> or contact the store.
      </p>
    </div>
  );
}
