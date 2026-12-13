"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A list of places to go, for small screens (a post's table of contents, the blog's categories): closed at its normal place
 * on the page. Once the reader has scrolled past it, a bar sticks to the bottom of the screen, above the quick-navigation
 * bar; tapping it opens the same list. Following a link closes it.
 */
export function MobileJumpMenu({ title, label, children }: { title: string; label: string; children: ReactNode }) {
  const inline = useRef<HTMLDetailsElement>(null);
  const [past, setPast] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = inline.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      // Past = out of view and above the viewport, not merely below it on first paint.
      const next = !!entry && !entry.isIntersecting && entry.boundingClientRect.bottom < 0;
      setPast(next);
      if (!next) setOpen(false);
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const close = (e: React.MouseEvent) => {
    if (!(e.target as Element).closest("a")) return;
    setOpen(false);
    // The in-page list closes too when it leads to another page; section jumps keep it as the reader left it.
    if (inline.current && !(e.target as Element).closest('a[href^="#"]')) inline.current.open = false;
  };

  return (
    <>
      <details className="bsb-bp-toc-m" ref={inline}>
        <summary>{title}</summary>
        <nav aria-label={label} onClick={close}>{children}</nav>
      </details>
      {past ? (
        <div className="bsb-bp-toc-bar" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
          {open ? <nav aria-label={label} className="bsb-bp-toc-bar-list" onClick={close}>{children}</nav> : null}
          <button type="button" className="bsb-bp-toc-bar-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <span>{title}</span>
            <span aria-hidden="true">{open ? "⌄" : "⌃"}</span>
          </button>
        </div>
      ) : null}
    </>
  );
}
