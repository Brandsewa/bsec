"use client";

import { useEffect } from "react";

/**
 * The page builder's "one preview tab" (block-editor `preview-tab.ts`): the admin cannot navigate a tab it has cut
 * off, so it sends the new preview address here and this page loads it. Only addresses on this same store are
 * accepted, so the message can never send the visitor anywhere else, whoever sent it.
 */
export function PreviewListener() {
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: unknown; url?: unknown } | null;
      if (data?.type !== "bs-preview:load" || typeof data.url !== "string") return;
      let target: URL;
      try {
        target = new URL(data.url);
      } catch {
        return;
      }
      if (target.origin !== window.location.origin) return;
      (e.source as Window | null)?.postMessage({ type: "bs-preview:loading" }, e.origin);
      window.location.replace(target.href);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return null;
}
