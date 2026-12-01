"use client";
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";

/**
 * A modal built on the native `<dialog>` and `showModal()` (Modern Web Guidance `dialog`, rule 1). The browser gives the
 * inert page, focus containment, the top layer, `::backdrop`, Escape and the back gesture, and focus return to the opener,
 * so callers must not add `role="dialog"`, `aria-modal`, focus traps, Escape handlers or a body scroll lock.
 * Scrolling behind it is stopped in CSS (`dialog:modal` / `::backdrop` rules in blocks.css and the web globals).
 *
 * `lightDismiss` sets `closedby="any"` (a click outside closes it). Safari has no `closedby` yet, so the same check runs
 * on the pointer there: a press and a release both outside the dialog's box close it.
 *
 * The browser globals are typed by hand: the blocks source is also type-checked by apps that compile without the DOM library.
 */
interface PointerLike {
  clientX: number;
  clientY: number;
}
interface DialogEl {
  open: boolean;
  showModal(): void;
  close(): void;
  querySelector(selector: string): { focus(): void } | null;
  getBoundingClientRect(): { left: number; right: number; top: number; bottom: number };
  addEventListener(type: string, listener: (e: PointerLike) => void): void;
  removeEventListener(type: string, listener: (e: PointerLike) => void): void;
}

const supportsClosedBy = (): boolean => {
  const ctor = (globalThis as { HTMLDialogElement?: { prototype: object } }).HTMLDialogElement;
  return !!ctor && "closedBy" in ctor.prototype;
};

export interface ModalDialogProps {
  open: boolean;
  /** Called after the dialog closed, however it closed (Escape, back gesture, click outside, a close button). */
  onClose: () => void;
  /** Accessible name when there is no visible title; otherwise pass `labelledBy`. */
  label?: string | undefined;
  labelledBy?: string | undefined;
  lightDismiss?: boolean | undefined;
  className?: string | undefined;
  style?: CSSProperties | undefined;
  testId?: string | undefined;
  /** A selector for the control to focus on open (the dialog's own default is its first focusable control). */
  initialFocus?: string | undefined;
  children: ReactNode;
}

export function ModalDialog({ open, onClose, label, labelledBy, lightDismiss = true, className, style, testId, initialFocus, children }: ModalDialogProps) {
  const ref = useRef<DialogEl | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      if (initialFocus) el.querySelector(initialFocus)?.focus();
    } else if (!open && el.open) el.close();
  }, [open, initialFocus]);

  // A parent that unmounts the dialog while it is open (a close button that just drops it) would skip the native close
  // steps and lose focus to <body>. Closing it here, before React removes the node, returns focus to the opener.
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      if (el?.open) el.close();
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The "close" event is queued, so it can arrive after the dialog was opened again (React's development StrictMode runs
    // the unmount cleanup, which closes it, and then the open effect again). Only report a close that still stands.
    const handleClose = () => {
      if (!el.open) onCloseRef.current();
    };
    el.addEventListener("close", handleClose);
    if (!lightDismiss || supportsClosedBy()) return () => el.removeEventListener("close", handleClose);
    // Test the pointer position, not the event target: the dialog is also the target for its own padding.
    const outside = (e: PointerLike) => {
      const r = el.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const down = (e: PointerLike) => {
      pressedOutside = outside(e);
    };
    const up = (e: PointerLike) => {
      if (pressedOutside && outside(e)) el.close();
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    return () => {
      el.removeEventListener("close", handleClose);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerup", up);
    };
  }, [lightDismiss]);

  return (
    <dialog
      ref={ref as never}
      className={className}
      style={style}
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      data-testid={testId}
      {...(lightDismiss ? ({ closedby: "any" } as object) : null)}
    >
      {children}
    </dialog>
  );
}
