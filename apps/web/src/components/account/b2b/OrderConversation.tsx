"use client";

import React, { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { b2bPost, buttonClass, cardClass, inputClass } from "./shared.ts";

export interface ThreadMessage {
  id: string;
  who: string;
  what: string;
  when: string;
  at: string;
  body: string;
}

/** Everything said on this order, and a reply that alerts the seller. The dates are formatted on the server. */
export function OrderConversation({ orderId, messages }: { orderId: string; messages: ThreadMessage[] }) {
  const router = useRouter();
  const base = useId();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError("");
    try {
      await b2bPost({ action: "message", id: orderId, body });
      setBody("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`${cardClass} space-y-3`} aria-labelledby={`${base}-h`}>
      <h2 id={`${base}-h`} className="text-base font-semibold">Conversation</h2>
      {messages.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">No messages yet.</p>
      ) : (
        <ol className="space-y-3 border-l border-[var(--border)] pl-3">
          {messages.map((m) => (
            <li key={m.id} className="text-sm">
              <p className="text-xs text-[var(--muted-foreground)]">
                <span className="font-semibold text-[var(--foreground)]">{m.who}</span> {m.what} · <time dateTime={m.at}>{m.when}</time>
              </p>
              <p className="break-words whitespace-pre-wrap">{m.body}</p>
            </li>
          ))}
        </ol>
      )}
      <form onSubmit={send} className="space-y-2">
        <label htmlFor={`${base}-m`} className="block text-sm font-medium">Message to the seller</label>
        <textarea id={`${base}-m`} rows={2} maxLength={2000} required value={body} onChange={(e) => setBody(e.target.value)} className={inputClass} />
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex justify-end">
          <button type="submit" className={buttonClass} disabled={busy || !body.trim()}>{busy ? "Sending..." : "Send message"}</button>
        </div>
      </form>
    </section>
  );
}
