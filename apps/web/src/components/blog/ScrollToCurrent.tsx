"use client";

import { useEffect, useRef } from "react";

/** Brings the selected link of a sideways-scrolling row into view, moving only the row and never the page. */
export function ScrollToCurrent() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const row = ref.current?.parentElement;
    const current = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !current) return;
    const hidden = current.getBoundingClientRect().right - row.getBoundingClientRect().right;
    if (hidden > 0) row.scrollLeft += current.getBoundingClientRect().left - row.getBoundingClientRect().left;
  });
  return <span ref={ref} hidden />;
}
