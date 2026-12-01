"use client";
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

/**
 * Background video that costs nothing until it is worth it. Server HTML carries only the poster; the file is attached
 * after idle, and only without Data Saver and without reduced-motion (those visitors keep the poster as background).
 */
export function BgVideo({ src, poster, style }: { src: string; poster?: string | undefined; style?: CSSProperties | undefined }) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    const matches = (query: string) => (globalThis as unknown as { matchMedia: (q: string) => { matches: boolean } }).matchMedia(query).matches;
    // Phones play it too (a merchant who picked a background video expects to see it there); the file is still attached
    // only after idle, so it never competes with LCP. Data Saver and reduced-motion visitors keep the poster.
    const allowed = !conn?.saveData && !matches("(prefers-reduced-motion: reduce)");
    if (!allowed) return;
    let cancelled = false;
    const start = () => {
      if (cancelled) return;
      // Structural cast: this file is also type-checked by packages without the DOM lib.
      const media = el as unknown as { src: string; play: () => Promise<void> };
      media.src = src;
      void media.play().catch(() => undefined);
    };
    const idle = (globalThis as unknown as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const timer = idle ? undefined : setTimeout(start, 1);
    if (idle) idle(start);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [src]);

  return <video ref={ref} loop muted playsInline preload="none" poster={poster} style={style} aria-hidden="true" />;
}

/**
 * The Video block's "autoplay and loop" video. The server HTML has no `autoplay` attribute; this starts it after hydration
 * only without Data Saver and without reduced motion (Modern Web Guidance `lazy-load-video-and-audio`, WCAG 2.2.2), so
 * those visitors see the poster and the controls instead of motion they did not ask for.
 */
export function AutoplayVideo({
  className,
  poster,
  controls,
  style,
  src,
  children,
}: {
  className?: string | undefined;
  poster?: string | undefined;
  controls: boolean;
  style?: CSSProperties | undefined;
  src?: string | undefined;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    const matches = (query: string) => (globalThis as unknown as { matchMedia: (q: string) => { matches: boolean } }).matchMedia(query).matches;
    if (conn?.saveData || matches("(prefers-reduced-motion: reduce)")) return;
    void (el as unknown as { play: () => Promise<void> }).play().catch(() => undefined);
  }, [src]);
  return (
    <video ref={ref} className={className} src={src} poster={poster} controls={controls} loop muted playsInline preload="none" style={style}>
      {children}
    </video>
  );
}
