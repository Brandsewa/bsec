"use client";

import React, { useEffect, useRef, useState } from "react";
import { ModalDialog } from "@bs/blocks/native-dialog";
import { paragraphs } from "@/lib/description-text.ts";

/**
 * The short description cut after two lines with a "Read more" link that opens the full description in a popup.
 * `full` is the product's long description; without one the popup shows the short text in full.
 */
export function ProductDescription({ title, short, full, clamp }: { title: string; short: string; full: string; clamp: boolean }) {
  const [open, setOpen] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const textRef = useRef<HTMLParagraphElement>(null);
  const preview = short || full;

  useEffect(() => {
    const el = textRef.current;
    if (!el || !clamp) return;
    const check = () => setOverflowing(el.scrollHeight > el.clientHeight + 1);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [clamp, preview]);

  if (!preview) return null;
  if (!clamp) return <p className="text-base leading-relaxed text-muted-foreground">{preview}</p>;

  const popupText = full || short;
  const canOpen = overflowing || (full !== "" && full !== preview);

  return (
    <div>
      <p ref={textRef} className="line-clamp-2 text-base leading-relaxed text-muted-foreground">
        {preview}
      </p>
      {canOpen ? (
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="mt-1 text-sm font-medium text-foreground underline underline-offset-4 hover:no-underline">
          Read more
        </button>
      ) : null}
      {open ? <DescriptionDialog title={title} text={popupText} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function DescriptionDialog({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  // A native modal (Modern Web Guidance `dialog`): inert page, focus containment, Escape, the back gesture, a tap outside
  // and focus return come from the browser.
  return (
    <ModalDialog
      open
      onClose={onClose}
      label={`About ${title}`}
      className="bs-skin mx-auto mb-0 mt-auto w-full max-w-xl rounded-t-2xl border-0 bg-background p-0 text-foreground shadow-xl backdrop:bg-black/50 sm:m-auto sm:w-[calc(100%-2rem)] sm:rounded-2xl"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <h1 className="text-lg font-semibold leading-snug">{title}</h1>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-muted">
            <svg aria-hidden className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="space-y-3 overflow-y-auto px-5 py-4 text-sm leading-relaxed text-muted-foreground">
          {paragraphs(text).map((p, i) => (
            <p key={i} className="whitespace-pre-line">
              {p}
            </p>
          ))}
        </div>
      </div>
    </ModalDialog>
  );
}
