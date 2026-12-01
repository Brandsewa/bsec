"use client";
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";

/**
 * Phone navigation: a swipeable side drawer (Modern Web Guidance `navigation-drawer`). It is a native modal `<dialog>` that
 * fills the screen, so the page behind (header and bottom bar included) is dimmed and inert, focus stays inside and returns
 * to the opener on close. Inside, a horizontal scroll-snap track has two stops, "open" (the sheet) and "closed" (an empty
 * spacer): the finger drives the sheet, and an IntersectionObserver closes the dialog once the sheet has left the screen.
 * The backdrop fades with the swipe (a scroll-driven animation, with a scroll listener where that is unsupported). It
 * closes on a swipe, a tap on the dimmed area, the Close button, Escape, the back gesture or a link. The storefront's bottom
 * bar opens it through the "bs:toggle-menu" window event. The links are drawn by the server and passed in as children.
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
  requestAnimationFrame(cb: () => void): number;
  CSS?: { supports(condition: string, value?: string): boolean };
  IntersectionObserver: new (
    cb: (entries: Array<{ intersectionRatio: number }>) => void,
    opts: { root: unknown; threshold: number[] },
  ) => { observe(el: unknown): void; disconnect(): void };
}
interface DrawerDialog {
  open: boolean;
  showModal(): void;
  close(): void;
  style: { setProperty(name: string, value: string): void };
  addEventListener(type: string, listener: (e: { preventDefault(): void; cancelable: boolean }) => void): void;
  removeEventListener(type: string, listener: (e: { preventDefault(): void; cancelable: boolean }) => void): void;
}
interface Scroller {
  offsetWidth: number;
  scrollLeft: number;
  scrollTo(opts: { left: number; behavior: "auto" | "instant" }): void;
  addEventListener(type: string, listener: () => void, opts?: { passive: boolean }): void;
  removeEventListener(type: string, listener: () => void): void;
}
interface Sheet {
  offsetWidth: number;
  contains(other: unknown): boolean;
}
const browser = (): BrowserEnv => globalThis as unknown as BrowserEnv;
const supports = (condition: string, value?: string) => Boolean(browser().CSS?.supports(condition, value));

export function MobileMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // The drawer mounts on first open (server HTML stays small) and then stays, so it can slide out and return focus.
  const [mounted, setMounted] = useState(false);
  const id = useId();
  const dialogRef = useRef<DrawerDialog | null>(null);
  const scrollerRef = useRef<Scroller | null>(null);
  const sheetRef = useRef<Sheet | null>(null);
  const closeRef = useRef<{ focus(opts: { preventScroll: boolean }): void } | null>(null);
  // True from showModal() until the sheet is fully on screen: the observer must not read the "closed" start as a close.
  const opening = useRef(false);

  const slideOut = () => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTo({ left: scroller.offsetWidth, behavior: "auto" });
  };

  // Open and close follow `open`: showModal() and slide the sheet in; to close, slide it out and let the observer close.
  useEffect(() => {
    const dialog = dialogRef.current;
    const scroller = scrollerRef.current;
    if (!dialog || !scroller) return;
    if (open && !dialog.open) {
      opening.current = true;
      dialog.showModal();
      // The guide's autofocus on Close: React does not write the attribute, and without it the scroll track (focusable as a
      // scroll container) would take focus first. preventScroll keeps the track at its closed stop for the slide-in.
      closeRef.current?.focus({ preventScroll: true });
      const slideIn = () => scroller.scrollTo({ left: 0, behavior: "auto" });
      if (supports("scroll-initial-target", "nearest")) slideIn();
      else {
        // Start from the closed stop so the sheet slides in; two frames let the jump commit first.
        scroller.scrollTo({ left: scroller.offsetWidth, behavior: "instant" });
        browser().requestAnimationFrame(() => browser().requestAnimationFrame(slideIn));
      }
    } else if (!open && dialog.open) slideOut();
  }, [open, mounted]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const scroller = scrollerRef.current;
    const sheet = sheetRef.current;
    if (!dialog || !scroller || !sheet) return;
    const env = browser();
    const visible = 1 / Math.max(1, env.innerWidth);
    const observer = new env.IntersectionObserver(
      (entries) => {
        const ratio = entries[entries.length - 1]?.intersectionRatio ?? 0;
        if (ratio === 1) opening.current = false;
        else if (ratio < visible && !opening.current && dialog.open) {
          dialog.close();
          setOpen(false);
        }
      },
      { root: dialog, threshold: [visible, 1] },
    );
    observer.observe(sheet);
    // Escape and the back gesture: slide out instead of vanishing (a repeated Escape may not be cancelable).
    const onCancel = (e: { preventDefault(): void; cancelable: boolean }) => {
      if (!e.cancelable) return;
      e.preventDefault();
      setOpen(false);
    };
    const onClose = () => setOpen(false);
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("close", onClose);
    // Backdrop fade where scroll-driven animations are not supported: the same mapping as the keyframes.
    const fade = () => dialog.style.setProperty("--drawer-backdrop", String(Math.max(0, 1 - scroller.scrollLeft / Math.max(1, sheet.offsetWidth))));
    const fallbackFade = !supports("animation-timeline: scroll()");
    if (fallbackFade) scroller.addEventListener("scroll", fade, { passive: true });
    return () => {
      observer.disconnect();
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("close", onClose);
      if (fallbackFade) scroller.removeEventListener("scroll", fade);
    };
  }, [mounted]);

  useEffect(() => {
    const toggle = () => {
      setMounted(true);
      setOpen((wasOpen) => !wasOpen);
    };
    browser().addEventListener(MOBILE_MENU_EVENT, toggle);
    return () => browser().removeEventListener(MOBILE_MENU_EVENT, toggle);
  }, []);

  useEffect(() => {
    if (!open) return;
    const env = browser();
    // Growing past the phone layout leaves nothing to show.
    const onResize = () => env.innerWidth >= 1024 && setOpen(false);
    env.addEventListener("resize", onResize);
    return () => env.removeEventListener("resize", onResize);
  }, [open]);

  // A tap on the dimmed area (inside the dialog, outside the sheet) or on a link closes it. Not closedby="any": the dialog
  // fills the screen, so taps land on it rather than on ::backdrop, and the sheet should slide out, not vanish.
  const onDialogClick = (e: MouseEvent<HTMLElement>) => {
    const target = e.target as { closest?: (selector: string) => unknown };
    if (!sheetRef.current?.contains(e.target) || target.closest?.("a")) setOpen(false);
  };

  return (
    <div className="bsb-mobile-menu">
      <button
        type="button"
        className="bsb-site-icon bsb-mobile-toggle"
        aria-label="Open menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
      >
        {HamburgerIcon}
      </button>
      {mounted ? (
        <dialog ref={dialogRef as never} id={id} className="bsb-drawer" aria-label="Menu" onClick={onDialogClick}>
          <div ref={scrollerRef as never} className="bsb-drawer-scroller">
            <div ref={sheetRef as never} className="bsb-drawer-sheet">
              <button ref={closeRef as never} type="button" className="bsb-site-icon bsb-mobile-close" aria-label="Close menu" onClick={() => setOpen(false)}>
                {CloseIcon}
              </button>
              {children}
            </div>
          </div>
        </dialog>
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
