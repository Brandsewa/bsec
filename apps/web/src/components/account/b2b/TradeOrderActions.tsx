"use client";

import React, { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { openRazorpay, type RazorpayParams } from "@/lib/razorpay-client.ts";
import { b2bPost, buttonClass, cardClass, inputClass, inr, quietButtonClass, toPaise } from "./shared.ts";

interface Props {
  id: string;
  stage: string;
  version: number;
  advancePercent: number;
  /** Payment asked for now, and everything still unpaid (less what is waiting for the seller's check). */
  dueNow: number;
  left: number;
  /** When the balance falls due, once that date is known. */
  dueOn: string | null;
  canPayOnline: boolean;
  bankDetails: string;
  allowBank: boolean;
  canClaim: boolean;
  canConfirmReceipt: boolean;
  claimable: Array<{ orderItemId: string; title: string; quantity: number; gross: number }>;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong");

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  async function run(work: () => Promise<string>) {
    setBusy(true);
    setError("");
    setDone("");
    try {
      setDone(await work());
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  const status = (
    <>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <p role="status" className="text-sm font-medium">{done}</p>
    </>
  );
  return { busy, run, status };
}

export function TradeOrderActions(props: Props) {
  const soReady = props.stage === "so_sent";
  const placed = ["confirmed", "dispatched", "delivered", "closed"].includes(props.stage);
  return (
    <div className="space-y-4">
      {props.canConfirmReceipt ? <Received {...props} /> : null}
      {soReady && props.advancePercent === 0 ? <Accept {...props} /> : null}
      {(soReady && props.dueNow > 0) || (placed && props.left > 0) ? <Pay key={`${props.stage}-${props.dueNow}-${props.left}`} {...props} /> : null}
      {soReady || props.stage === "po_submitted" ? <Reply {...props} /> : null}
      {props.canClaim ? <Claim {...props} /> : null}
    </div>
  );
}

function Received({ id }: Props) {
  const { busy, run, status } = useAction();
  return (
    <section className={`${cardClass} space-y-2`}>
      <h2 className="text-base font-semibold">Have the goods arrived?</h2>
      <p className="text-sm text-[var(--muted-foreground)]">This tells the seller you have them. You can still report damaged, missing or wrong goods afterwards.</p>
      <button type="button" className={buttonClass} disabled={busy} onClick={() => void run(async () => (await b2bPost({ action: "received", id }), "Thank you. The seller has been told."))}>
        {busy ? "Saving..." : "Yes, I received the goods"}
      </button>
      {status}
    </section>
  );
}

function Accept({ id, version }: Props) {
  const { busy, run, status } = useAction();
  return (
    <section className={`${cardClass} space-y-2`}>
      <h2 className="text-base font-semibold">Accept this sales order</h2>
      <p className="text-sm text-[var(--muted-foreground)]">Nothing to pay now. Accepting places the order.</p>
      <button type="button" className={buttonClass} disabled={busy} onClick={() => void run(async () => (await b2bPost({ action: "confirm", id, version }), "Order placed."))}>
        {busy ? "Placing..." : "Confirm order"}
      </button>
      {status}
    </section>
  );
}

const SHORT = [
  { value: "paying_rest_later", label: "I will pay the rest later" },
  { value: "damaged", label: "Some goods were damaged" },
  { value: "short_delivery", label: "Some goods are missing" },
  { value: "wrong_item", label: "Wrong item sent" },
  { value: "other", label: "Other" },
];

function Pay({ id, stage, dueNow, left, dueOn, canPayOnline, allowBank, bankDetails }: Props) {
  const base = useId();
  const { busy, run, status } = useAction();
  const suggested = dueNow > 0 ? dueNow : left;
  const [amount, setAmount] = useState(String(suggested / 100));
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("paying_rest_later");
  const [note, setNote] = useState("");
  const paise = toPaise(amount);
  // Before the order is placed at least the advance is due; afterwards, paying less needs a reason.
  const short = stage !== "so_sent" && paise !== null && paise < dueNow;
  const body = () => {
    if (paise === null) throw new Error("Enter the amount as a number");
    return { id, amount: paise, ...(short ? { shortReason: reason, shortNote: note } : {}) };
  };

  async function online() {
    await run(async () => {
      const params = await b2bPost<RazorpayParams>({ action: "online", ...body() });
      const outcome = await openRazorpay(params, async (r) => {
        await b2bPost({ action: "verify", id, razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature });
      }, undefined, { retryInWindow: true });
      if (outcome.status === "failed") throw new Error(outcome.message);
      return outcome.status === "paid" ? "Payment received." : "";
    });
  }

  function bank(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await b2bPost({ action: "bank", ...body(), reference });
      setReference("");
      return "Thank you. The seller will check the transfer.";
    });
  }

  return (
    <section className={`${cardClass} space-y-3`} aria-labelledby={`${base}-h`}>
      <h2 id={`${base}-h`} className="text-base font-semibold">{stage === "so_sent" ? "Pay to place this order" : "Pay the balance"}</h2>
      <p className="text-sm">
        {dueNow > 0 ? <>Due now <strong>{inr(dueNow)}</strong>.</> : <>Still to pay <strong>{inr(left)}</strong>{dueOn ? `, due ${dueOn}` : ", not due yet"}. You can pay early.</>}
      </p>
      <div className="max-w-xs">
        <label htmlFor={`${base}-amount`} className="mb-1 block text-sm font-medium">Amount you are paying (₹)</label>
        <input id={`${base}-amount`} inputMode="decimal" className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      {short ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <fieldset className="space-y-1">
            <legend className="mb-1 text-sm font-medium">Why are you paying less?</legend>
            {SHORT.map((s) => (
              <label key={s.value} className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${base}-reason`} value={s.value} checked={reason === s.value} onChange={() => setReason(s.value)} />
                {s.label}
              </label>
            ))}
          </fieldset>
          <div>
            <label htmlFor={`${base}-note`} className="mb-1 block text-sm font-medium">Note to the seller</label>
            <input id={`${base}-note`} className={inputClass} required value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
      ) : null}
      {canPayOnline ? (
        <button type="button" className={buttonClass} disabled={busy} onClick={() => void online()}>Pay online</button>
      ) : null}
      {allowBank ? (
        <form onSubmit={bank} className="space-y-2 border-t border-[var(--border)] pt-3">
          <h3 className="text-sm font-semibold">Or pay by bank transfer</h3>
          {bankDetails ? <p className="whitespace-pre-line text-sm">{bankDetails}</p> : <p className="text-sm text-[var(--muted-foreground)]">Ask the seller for the account details.</p>}
          <label htmlFor={`${base}-ref`} className="block text-sm font-medium">Transaction reference (UTR) after you transfer</label>
          <input id={`${base}-ref`} className={`${inputClass} max-w-xs`} required minLength={4} maxLength={100} autoComplete="off" value={reference} onChange={(e) => setReference(e.target.value)} />
          <button type="submit" className={quietButtonClass} disabled={busy}>Mark as paid</button>
        </form>
      ) : null}
      {status}
    </section>
  );
}

function Reply({ id, stage }: Props) {
  const base = useId();
  const { busy, run, status } = useAction();
  const [note, setNote] = useState("");
  const send = (reply: "change" | "decline") => void run(async () => (await b2bPost({ action: "reply", id, reply, note }), reply === "change" ? "Sent to the seller." : "Declined."));
  return (
    <details className={cardClass}>
      <summary className="cursor-pointer text-sm font-semibold">{stage === "so_sent" ? "Ask for a change or decline" : "Cancel this purchase order"}</summary>
      <div className="mt-3 space-y-2">
        <label htmlFor={`${base}-note`} className="block text-sm font-medium">Message to the seller</label>
        <textarea id={`${base}-note`} className={inputClass} rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          {stage === "so_sent" ? <button type="button" className={quietButtonClass} disabled={busy || !note.trim()} onClick={() => send("change")}>Ask for a change</button> : null}
          <button type="button" className={quietButtonClass} disabled={busy || !note.trim()} onClick={() => send("decline")}>{stage === "so_sent" ? "Decline" : "Cancel order"}</button>
        </div>
        {status}
      </div>
    </details>
  );
}

function Claim({ id, claimable }: Props) {
  const base = useId();
  const { busy, run, status } = useAction();
  const [type, setType] = useState("damaged");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Record<string, { quantity: string; amount: string }>>({});
  const [photos, setPhotos] = useState<Array<{ id: string; name: string }>>([]);
  const [photoNote, setPhotoNote] = useState("");

  async function addPhotos(files: FileList | null) {
    for (const file of Array.from(files ?? []).slice(0, 5 - photos.length)) {
      setPhotoNote(`Uploading ${file.name}...`);
      try {
        const ready = await b2bPost<{ mediaId: string; uploadUrl: string; storageKey: string; headers: Record<string, string> }>({ action: "photo", id, filename: file.name, mime: file.type, bytes: file.size });
        const upload = await fetch(ready.uploadUrl, { method: "PUT", headers: ready.headers, body: file });
        if (!upload.ok) throw new Error(`Could not upload ${file.name}`);
        const done = await b2bPost<{ id: string }>({ action: "photoDone", id, mediaId: ready.mediaId, storageKey: ready.storageKey });
        setPhotos((all) => [...all, { id: done.id, name: file.name }]);
        setPhotoNote("");
      } catch (err) {
        setPhotoNote(err instanceof Error ? err.message : "Could not upload the photo");
        return;
      }
    }
  }

  function setQuantity(item: Props["claimable"][number], quantity: string) {
    const q = Math.min(item.quantity, Math.max(0, Math.floor(Number(quantity) || 0)));
    setRows((r) => ({ ...r, [item.orderItemId]: { quantity, amount: q ? String(Math.round((item.gross * q) / item.quantity) / 100) : "" } }));
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const lines = Object.entries(rows)
        .filter(([, r]) => Number(r.quantity) > 0)
        .map(([orderItemId, r]) => ({ orderItemId, quantity: Number(r.quantity), amount: toPaise(r.amount) ?? 0 }));
      if (lines.length === 0) throw new Error("Enter how many of which item");
      await b2bPost({ action: "claim", id, type, note, lines, ...(photos.length ? { photos: photos.map((p) => p.id) } : {}) });
      setRows({});
      setPhotos([]);
      setNote("");
      return "Your claim was sent. You can pay the rest now.";
    });
  }

  return (
    <details className={cardClass}>
      <summary className="cursor-pointer text-sm font-semibold">Report damaged, missing or wrong goods</summary>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <fieldset className="flex flex-wrap gap-4">
          <legend className="mb-1 text-sm font-medium">What happened?</legend>
          {[["damaged", "Damaged"], ["short", "Missing items"], ["wrong", "Wrong item"], ["other", "Other"]].map(([value = "", label]) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <input type="radio" name={`${base}-type`} value={value} checked={type === value} onChange={() => setType(value)} />
              {label}
            </label>
          ))}
        </fieldset>
        {claimable.map((item) => (
          <fieldset key={item.orderItemId} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_6rem_9rem]">
            <legend className="col-span-full text-sm font-medium">{item.title} (ordered {item.quantity})</legend>
            <label className="text-xs sm:col-start-2">How many
              <input type="number" inputMode="numeric" min={0} max={item.quantity} className={inputClass} value={rows[item.orderItemId]?.quantity ?? ""} onChange={(e) => setQuantity(item, e.target.value)} />
            </label>
            <label className="text-xs">Amount held back (₹)
              <input inputMode="decimal" className={inputClass} value={rows[item.orderItemId]?.amount ?? ""} onChange={(e) => setRows((r) => ({ ...r, [item.orderItemId]: { quantity: r[item.orderItemId]?.quantity ?? "", amount: e.target.value } }))} />
            </label>
          </fieldset>
        ))}
        <div>
          <label htmlFor={`${base}-note`} className="mb-1 block text-sm font-medium">Describe the problem</label>
          <textarea id={`${base}-note`} className={inputClass} rows={3} required maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${base}-photos`} className="mb-1 block text-sm font-medium">Photos (up to 5, optional)</label>
          <input id={`${base}-photos`} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={photos.length >= 5} className="text-sm" onChange={(e) => { void addPhotos(e.target.files); e.target.value = ""; }} />
          <p className="text-xs text-[var(--muted-foreground)]" aria-live="polite">{photoNote || photos.map((p) => p.name).join(", ")}</p>
        </div>
        <button type="submit" className={quietButtonClass} disabled={busy}>Send claim</button>
        {status}
      </form>
    </details>
  );
}
