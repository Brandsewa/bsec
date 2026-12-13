"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { PurchaseOrderDialog, type Address, type SavedAddress } from "./PurchaseOrderDialog.tsx";
import { b2bPost, buttonClass, cardClass, quietButtonClass } from "./shared.ts";

/** A saved draft: keep editing it, send it, or throw it away. */
export function DraftActions({ id, companyAddress, saved }: { id: string; companyAddress: Address | null; saved: SavedAddress[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [sure, setSure] = useState(false);

  async function run(kind: "send" | "delete") {
    setBusy(kind);
    setError("");
    try {
      if (kind === "delete") {
        await b2bPost({ action: "draftDelete", id });
        router.push("/account/trade?tab=purchase-orders");
      } else {
        // Sent exactly as saved, at today's prices.
        const draft = await b2bPost<{ poNumber: string; note: string; shippingAddress: Address; items: Array<{ variantId: string; quantity: number }> }>({ action: "draftGet", id });
        const address = draft.shippingAddress.addressLine1 ? { shippingAddress: draft.shippingAddress } : {};
        await b2bPost({ action: "submit", id, lines: draft.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })), ...(draft.poNumber ? { poNumber: draft.poNumber } : {}), ...(draft.note ? { note: draft.note } : {}), ...address });
        setBusy("");
      }
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setBusy("");
    }
  }

  return (
    <section className={`${cardClass} space-y-3`}>
      <h2 className="text-base font-semibold">This purchase order is a draft</h2>
      <p className="text-sm text-[var(--muted-foreground)]">The seller sees it only after you send it.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} disabled={busy !== ""} onClick={() => void run("send")}>{busy === "send" ? "Sending..." : "Send purchase order"}</button>
        <PurchaseOrderDialog companyAddress={companyAddress} saved={saved} draftId={id} label="Edit draft" quiet />
        {sure ? (
          <button type="button" className={quietButtonClass} disabled={busy !== ""} onClick={() => void run("delete")}>{busy === "delete" ? "Deleting..." : "Yes, delete this draft"}</button>
        ) : (
          <button type="button" className={quietButtonClass} disabled={busy !== ""} onClick={() => setSure(true)}>Delete draft</button>
        )}
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </section>
  );
}
