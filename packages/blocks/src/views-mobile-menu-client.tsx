"use client";
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { ModalDialog } from "./native-dialog-client.tsx";

/**
 * Phone navigation: a side drawer that opens under the header (so the logo stays visible) and covers most of the screen.
 * It is a native modal `<dialog>` (Modern Web Guidance `navigation-drawer`, `dialog`): the page behind is inert, focus stays
 * inside, and Escape, the back gesture, a tap outside or a link close it. The backdrop is clear over the header and the
 * bottom bar, so they stay visible, and a tap there closes the menu. The storefront's bottom bar opens it through the
 * "bs:toggle-menu" window event. The links themselves are drawn by the server and passed in as children.
 */

const HamburgerIcon = (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="3" y1="12" x2="21" y2="12" />
    <line x1="3" y1="6" x2="21" y2="6" />
    <line x1="3" y1="18" x2="21" y2="18" />
  </svg>
);

const CloseIcon = (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

export const MOBILE_MENU_EVENT = "bs:toggle-menu";

/**
 * The browser globals this component touches, typed by hand: the blocks source is also type-checked by apps that compile
 * without the DOM library (the platform API), where `window` and `document` do not exist as types.
 */
interface BrowserEnv {
  innerWidth: number;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}
const browser = (): BrowserEnv => globalThis as unknown as BrowserEnv;

export function MobileMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // The dialog mounts on first open (server HTML stays small) and then stays, so closing returns focus to the opener.
  const [mounted, setMounted] = useState(false);
  const [top, setTop] = useState(56);
  const anchor = useRef<HTMLSpanElement>(null);

  /** The drawer starts where the header ends, wherever the page is scrolled to. */
  const measure = () => {
    const header = (anchor.current as unknown as { closest?: (selector: string) => { getBoundingClientRect(): { bottom: number } } | null } | null)?.closest?.("header");
    if (header) setTop(Math.max(0, Math.round(header.getBoundingClientRect().bottom)));
  };
  const show = () => {
    measure();
    setMounted(true);
    setOpen(true);
  };

  useEffect(() => {
    const toggle = () => {
      measure();
      setMounted(true);
      setOpen((wasOpen) => !wasOpen);
    };
    browser().addEventListener(MOBILE_MENU_EVENT, toggle);
    return () => browser().removeEventListener(MOBILE_MENU_EVENT, toggle);
  }, []);

  useEffect(() => {
    if (!open) return;
    const env = browser();
    // Rotating the phone or growing past the phone layout leaves nothing to show.
    const onResize = () => (env.innerWidth >= 1024 ? setOpen(false) : measure());
    env.addEventListener("resize", onResize);
    return () => env.removeEventListener("resize", onResize);
  }, [open]);

  const onDrawerClick = (e: MouseEvent<HTMLElement>) => {
    if ((e.target as { closest?: (selector: string) => unknown }).closest?.("a")) setOpen(false);
  };

  return (
    <div className="bsb-mobile-menu">
      <span ref={anchor} hidden />
      <button type="button" className="bsb-site-icon bsb-mobile-toggle" aria-label="Open menu" aria-expanded={open} onClick={show}>
        {HamburgerIcon}
      </button>
      {mounted ? (
        <ModalDialog
          open={open}
          onClose={() => setOpen(false)}
          label="Menu"
          className="bsb-mobile-drawer"
          style={{ "--bsb-menu-top": `${top}px` } as CSSProperties}
        >
          <div className="bsb-mobile-drawer-body" onClick={onDrawerClick}>
            <button type="button" className="bsb-site-icon bsb-mobile-close" aria-label="Close menu" onClick={() => setOpen(false)}>
              {CloseIcon}
            </button>
            {children}
          </div>
        </ModalDialog>
      ) : null}
    </div>
  );
}

interface DropEl {
  closest(selector: string): DropEl | null;
  classList: { add(c: string): void; remove(c: string): void; contains(c: string): boolean };
  contains(other: unknown): boolean;
  querySelector(selector: string): DropEl | null;
  setAttribute(name: string, value: string): void;
  focus?(): void;
  blur?(): void;
}
interface DropDoc {
  activeElement: DropEl | null;
  querySelectorAll(selector: string): ArrayLike<DropEl>;
  addEventListener(type: string, listener: (e: { target: unknown; key?: string }) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (e: { target: unknown; key?: string }) => void, capture?: boolean): void;
}

/**
 * Desktop dropdowns (disclosure pattern, Modern Web Guidance navbar / menu). Each parent item is a link plus a chevron
 * button; the button opens and closes the panel (.bsb-dd-open) and keeps aria-expanded true to what is shown. Escape closes
 * the open panel and returns focus to its button; a click or focus outside closes it. Hover still opens panels for a mouse.
 * A client-side page change keeps the header (and the pointer) where it was, so a click on a link inside a panel also closes
 * it until the pointer or focus moves elsewhere (.bsb-dd-closed). Renders nothing.
 */
export function NavDropdownCloser() {
  useEffect(() => {
    const doc = (globalThis as unknown as { document: DropDoc }).document;
    const setOpen = (item: DropEl, open: boolean) => {
      if (open) item.classList.add("bsb-dd-open");
      else item.classList.remove("bsb-dd-open");
      item.querySelector(".bsb-dd-toggle")?.setAttribute("aria-expanded", String(open));
    };
    const closeAll = (except?: DropEl | null) => {
      const open = doc.querySelectorAll(".bsb-has-dropdown.bsb-dd-open");
      for (let i = 0; i < open.length; i++) {
        const el = open[i];
        if (el && el !== except) setOpen(el, false);
      }
    };
    const onClick = (e: { target: unknown }) => {
      const target = e.target as DropEl;
      const toggle = target.closest?.(".bsb-dd-toggle");
      const item = target.closest?.(".bsb-has-dropdown");
      if (toggle && item) {
        const opening = !item.classList.contains("bsb-dd-open");
        closeAll(item);
        item.classList.remove("bsb-dd-closed");
        setOpen(item, opening);
        return;
      }
      if (item && target.closest?.(".bsb-dropdown-menu")) {
        item.classList.add("bsb-dd-closed");
        setOpen(item, false);
        doc.activeElement?.blur?.();
        return;
      }
      if (!item) closeAll();
    };
    const onKey = (e: { target: unknown; key?: string }) => {
      if (e.key !== "Escape") return;
      const item = (e.target as DropEl).closest?.(".bsb-has-dropdown");
      if (!item || !item.classList.contains("bsb-dd-open")) return;
      setOpen(item, false);
      item.querySelector(".bsb-dd-toggle")?.focus?.();
    };
    const onFocus = (e: { target: unknown }) => {
      const closed = doc.querySelectorAll(".bsb-dd-closed");
      for (let i = 0; i < closed.length; i++) {
        const el = closed[i];
        if (el && !el.contains(e.target)) el.classList.remove("bsb-dd-closed");
      }
      // Focus moved out of an open panel and its button: close it.
      closeAll((e.target as DropEl).closest?.(".bsb-has-dropdown") ?? null);
    };
    const reopen = (e: { target: unknown }) => {
      const closed = doc.querySelectorAll(".bsb-dd-closed");
      for (let i = 0; i < closed.length; i++) {
        const el = closed[i];
        if (el && !el.contains(e.target)) el.classList.remove("bsb-dd-closed");
      }
    };
    doc.addEventListener("click", onClick, true);
    doc.addEventListener("keydown", onKey);
    doc.addEventListener("mouseover", reopen);
    doc.addEventListener("focusin", onFocus);
    return () => {
      doc.removeEventListener("click", onClick, true);
      doc.removeEventListener("keydown", onKey);
      doc.removeEventListener("mouseover", reopen);
      doc.removeEventListener("focusin", onFocus);
    };
  }, []);
  return null;
}
