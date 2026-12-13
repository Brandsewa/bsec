"use client";

import { useState } from "react";
import type { ComponentType, ReactNode } from "react";
import type { GalleryViewerImage } from "@bs/blocks";

type Viewer = ComponentType<{ images: GalleryViewerImage[]; initialOpen: number; children: ReactNode }>;

/**
 * The gallery grid stays server-rendered. The viewer (arrows, thumbnails, keyboard, swipe) is a separate chunk fetched on the first
 * click, so no page carries it up front; it then opens on the picture that was clicked. The viewer sits beside the pictures: they are
 * never re-created, so a slider around them keeps its place and its controls, and focus returns to the picture that was opened.
 */
export function GalleryClient({ images, children }: { images: GalleryViewerImage[]; children: ReactNode }) {
  const [clicked, setClicked] = useState<{ index: number; n: number } | null>(null);
  const [V, setV] = useState<Viewer | null>(null);

  const open = (target: EventTarget | null) => {
    const item = (target as HTMLElement | null)?.closest<HTMLElement>("[data-gal-i]");
    if (!item) return false;
    item.focus();
    const index = Number(item.dataset.galI);
    setClicked((c) => ({ index, n: (c?.n ?? 0) + 1 }));
    if (!V) void import("./GalleryViewer.tsx").then((m) => setV(() => m.GalleryViewer));
    return true;
  };

  return (
    <>
      <div
        onClick={(e) => open(e.target) && e.preventDefault()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && open(e.target) && e.preventDefault()}
      >
        {children}
      </div>
      {V && clicked ? (
        <V key={clicked.n} images={images} initialOpen={clicked.index}>
          {null}
        </V>
      ) : null}
    </>
  );
}
