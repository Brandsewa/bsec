import React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { evaluateStorefrontAccess, getRecoveryUnsubscribeView } from "@bs/domain";
import { AuthShell } from "@bs/ui";
import { StopRemindersButton } from "@/components/cart/StopRemindersButton.tsx";
import { server } from "@/server/runtime.ts";

export const metadata: Metadata = {
  title: "Cart reminders",
  description: "Stop reminder emails about your cart",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function CartRemindersPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const { rt } = server();
  const access = await evaluateStorefrontAccess(rt, host, { headers: h });
  if (!access.tenantId) notFound();

  // Reading the link changes nothing; only the button (a POST) stops the reminders.
  const state = await getRecoveryUnsubscribeView(rt._db.db, access.tenantId, token);

  return (
    <AuthShell
      title="Cart reminders"
      subtitle={
        state === "invalid"
          ? "This link is not valid or has expired."
          : state === "subscribed"
            ? "Stop reminder emails about carts you have left at this store?"
            : "You will not get cart reminders from this store."
      }
      variant="centered"
    >
      <div className="space-y-4">
        {state === "invalid" ? null : <StopRemindersButton token={token} alreadyDone={state === "unsubscribed"} />}
        <div className="border-t border-border pt-4">
          <Link href="/" className="text-sm font-medium text-primary hover:opacity-70 transition-opacity">
            ← Back to the store
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
