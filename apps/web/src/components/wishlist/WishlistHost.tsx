"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * One listener for every heart on the page (ADR-059). Cards and headers render plain `[data-wish]` buttons on the server;
 * this marks and handles them, so no card is hydrated. The list code loads after the page is idle, or on the first click.
 */
export function WishlistHost() {
  const pathname = usePathname();
  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    let loading: Promise<void> | null = null;
    const start = () =>
      (loading ??= import("./paint.ts").then((m) => {
        if (!gone) stop = m.startWishlist();
      }));
    const onClick = (e: MouseEvent) => {
      const button = (e.target as Element).closest?.<HTMLElement>("[data-wish]");
      if (!button) return;
      e.preventDefault();
      e.stopPropagation();
      void start().then(async () => (await import("./paint.ts")).toggle(button));
    };
    document.addEventListener("click", onClick, true);
    const idle = window.requestIdleCallback ? window.requestIdleCallback(() => void start()) : window.setTimeout(() => void start(), 800);
    return () => {
      gone = true;
      document.removeEventListener("click", onClick, true);
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else clearTimeout(idle);
      stop?.();
    };
    // Signing in or out changes the page, so look again.
  }, [pathname]);
  return null;
}
