"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { MyBooking } from "@bs/domain";
import { LocalTime, whenHere } from "./LocalTime.tsx";

async function change(body: object): Promise<void> {
  const res = await fetch("/api/storefront/bookings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
}

const button = "rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs font-semibold disabled:opacity-50";

export function MyBookings({ bookings }: { bookings: MyBooking[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  /** The booking being moved, the dates it could move to, and whether cancelling is being confirmed. */
  const [moving, setMoving] = useState<{ id: string; dates: Array<{ id: string; startsAt: string }> } | null>(null);
  const [confirming, setConfirming] = useState("");

  async function run(id: string, work: () => Promise<void>) {
    setBusy(id);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy("");
    }
  }

  const openMove = (b: MyBooking) =>
    run(b.id, async () => {
      const res = await fetch(`/api/storefront/bookings?productId=${b.productId}`);
      const data = (await res.json()) as { offer: { sessions: Array<{ id: string; startsAt: string; free: number }> } | null };
      setMoving({ id: b.id, dates: (data.offer?.sessions ?? []).filter((s) => s.free >= b.places && s.startsAt !== b.startsAt) });
    });

  if (bookings.length === 0) return <p className="text-sm text-[var(--muted-foreground)]">You have no bookings yet.</p>;
  return (
    <>
      {error ? <p role="alert" className="mb-2 text-sm text-destructive">{error}</p> : null}
      <ul className="space-y-3">
        {bookings.map((b) => (
          <li key={b.id} className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 text-sm">
            <p className="font-semibold">{b.productTitle}</p>
            <p>
              <LocalTime iso={b.startsAt} /> · {b.durationMinutes} min{b.places > 1 ? ` · ${b.places} places` : ""}{b.pass ? " · Monthly pass" : ""}
            </p>
            <p className="text-xs text-[var(--muted-foreground)]">
              {b.status === "confirmed" ? "Confirmed" : b.status === "pending" ? "Waiting for payment" : "Cancelled"}
              {b.refundStatus === "requested" ? " · refund waiting for the store" : b.refundStatus === "approved" ? " · refund approved" : b.refundStatus === "declined" ? " · not refunded" : ""}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {b.joinUrl ? (
                <a href={b.joinUrl} target="_blank" rel="noopener noreferrer" className={button}>
                  Join class
                </a>
              ) : null}
              {b.canChange ? (
                <>
                  <button type="button" className={button} disabled={busy === b.id} onClick={() => void openMove(b)}>
                    Change date
                  </button>
                  {confirming === b.id ? (
                    <>
                      <span className="text-xs">{b.pass ? "A pass class is not refunded." : "The store will review your refund."}</span>
                      <button type="button" className={`${button} text-destructive`} disabled={busy === b.id} onClick={() => void run(b.id, async () => { await change({ action: "cancel", id: b.id }); setConfirming(""); router.refresh(); })}>
                        Yes, cancel
                      </button>
                      <button type="button" className={button} onClick={() => setConfirming("")}>Keep</button>
                    </>
                  ) : (
                    <button type="button" className={button} onClick={() => setConfirming(b.id)}>Cancel booking</button>
                  )}
                </>
              ) : null}
            </div>
            {moving?.id === b.id ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {moving.dates.length === 0 ? <p className="text-xs">No other dates are open.</p> : null}
                {moving.dates.slice(0, 20).map((d) => (
                  <button key={d.id} type="button" className={button} disabled={busy === b.id} onClick={() => void run(b.id, async () => { await change({ action: "reschedule", id: b.id, sessionId: d.id }); setMoving(null); router.refresh(); })}>
                    {whenHere(d.startsAt)}
                  </button>
                ))}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}
