"use client";

import React, { useEffect, useState } from "react";

/**
 * "Take the buyer on to the merchant's own page after payment" (ADR-060 link behaviour "redirect"). It counts down and can be cancelled, it
 * only ever runs once per order in a browser, and the order page stays reachable, so a returning buyer is never bounced again.
 */
export function AutoContinue({ href, label, orderToken, seconds = 6 }: { href: string; label: string; orderToken: string; seconds?: number }) {
  const key = `bs-continue-${orderToken}`;
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(key)) return;
    } catch {
      return;
    }
    // Started from a timer callback (not synchronously in the effect), so server and first client render stay identical.
    const t = window.setTimeout(() => setLeft(seconds), 0);
    return () => window.clearTimeout(t);
  }, [key, seconds]);

  useEffect(() => {
    if (left === null) return;
    if (left <= 0) {
      try {
        window.sessionStorage.setItem(key, "1");
      } catch {
        /* the page works without it */
      }
      window.location.assign(href);
      return;
    }
    const t = window.setTimeout(() => setLeft((n) => (n === null ? n : n - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [left, href, key]);

  return (
    <div className="mt-3 text-sm text-muted-foreground" role="status" aria-live="polite">
      {left !== null && left > 0 ? (
        <>
          Taking you to <strong className="text-foreground">{label}</strong> in {left}s.{" "}
          <button type="button" className="underline underline-offset-2" onClick={() => setLeft(null)}>
            Stay on this page
          </button>
        </>
      ) : null}
    </div>
  );
}
