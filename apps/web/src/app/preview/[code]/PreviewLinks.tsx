"use client";

import { useEffect } from "react";
import { previewTarget } from "@/lib/theme-preview-links.ts";

/**
 * Keeps a theme preview's own links inside the preview. It listens on the window, before the page's links see the
 * click, and nothing on a preview may post: there is no shop behind it.
 */
export function PreviewLinks() {
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!link || e.button !== 0 || link.hasAttribute("data-preview-own")) return;
      const href = link.getAttribute("href") ?? "";
      if (href.startsWith("#") || href.startsWith("?") || /^(mailto|tel):/i.test(href)) return;
      const url = new URL(href, window.location.href);
      e.preventDefault();
      e.stopPropagation();
      // Another website opens beside the preview.
      if (url.origin !== window.location.origin) {
        window.open(url.href, "_blank", "noopener,noreferrer");
        return;
      }
      const target = previewTarget(url.pathname);
      window.location.assign(`?${new URLSearchParams(target)}`);
    };
    const submit = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("click", click, true);
    window.addEventListener("submit", submit, true);
    return () => {
      window.removeEventListener("click", click, true);
      window.removeEventListener("submit", submit, true);
    };
  }, []);
  return null;
}
