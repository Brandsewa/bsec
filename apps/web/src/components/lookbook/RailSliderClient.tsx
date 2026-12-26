"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { RailSliderModel } from "@bs/blocks";
import { useMoney } from "@/components/market/MarketProvider.tsx";
import { AddButton, Options, Price, useChoice } from "./chooser.tsx";

type Garment = RailSliderModel["items"][number];

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const pad2 = (n: number) => String(n + 1).padStart(2, "0");

/** Quadratic Bézier wire sag Y offset (px) at normalized x ∈ [0, 1]. Returns 0 when straight. */
function wireSagAt(t: number, maxSag: number): number {
  if (maxSag === 0) return 0;
  const clamped = Math.max(0, Math.min(1, t));
  return 4 * maxSag * clamped * (1 - clamped);
}

const ArrowLeft = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M19 12H5m6-6-6 6 6 6" />
  </svg>
);

const ArrowRight = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14m-6-6 6 6-6 6" />
  </svg>
);

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

/**
 * Back curve of the brushed-steel hook: rendered on a layer BEHIND the wire so the solid wire
 * cleanly occludes the descending rear tip (never showing the backside through the rail).
 */
function SteelHookBack({ gradId }: { gradId: string }) {
  return (
    <svg className="bsb-rs-hook-svg bsb-rs-hook-back" viewBox="0 0 28 66" width="28" height="66" fill="none" aria-hidden="true">
      <path d="M 8.2 9.2 C 8.2 13.2 9.2 16.5 11.2 18.5" stroke={`url(#${gradId})`} strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Front arch & vertical shaft of the brushed-steel hook: rendered OPAQUE (outside multiply blend)
 * with its arch peaking distinctly ABOVE the rail wire and descending cleanly into the hanger ferrule.
 */
function SteelHookFront({ gradId }: { gradId: string }) {
  return (
    <svg className="bsb-rs-hook-svg bsb-rs-hook-front" viewBox="0 0 28 66" width="28" height="66" fill="none" aria-hidden="true">
      {/* Subtle contact shadow cast forward onto the rail top */}
      <path d="M 14 24 C 14 19 20 16.5 20 11 C 20 5.5 17 2.8 13.5 2.8 C 9.8 2.8 8.2 6.2 8.2 11" stroke="rgb(0 0 0 / 0.16)" strokeWidth="3.6" strokeLinecap="round" transform="translate(0 1.4)" />
      {/* Solid brushed-steel arch curving snugly above the wire (wire centerline sits at y = 11) */}
      <path d="M 14 66 L 14 24 C 14 19 20 16.5 20 11 C 20 5.5 17 2.8 13.5 2.8 C 9.8 2.8 8.2 6.2 8.2 11" stroke={`url(#${gradId})`} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      {/* Crisp collar ferrule where metal shaft seats into wood hanger apex */}
      <rect x="11.2" y="57" width="5.6" height="6.5" rx="1.4" fill="#7c8088" />
    </svg>
  );
}

/**
 * Non-modal side drawer (desktop >= 1024px) & tall bottom peek sheet docked strictly above the
 * mobile bottom navbar (< 1024px). Uses the same z-index / backdrop pattern as RunwayLookbook so
 * the mobile navbar stays bright, visible, and tappable underneath.
 */
function GarmentDrawer({
  garment,
  index,
  total,
  showPrices,
  onStep,
  onClose,
}: {
  garment: Garment;
  index: number;
  total: number;
  showPrices: boolean;
  onStep(dir: 1 | -1): void;
  onClose(): void;
}) {
  const choice = useChoice(garment.slug);
  const trackRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [slideIdx, setSlideIdx] = useState(0);

  const slides = useMemo(() => {
    const list: Array<{ key: string; src: string; alt: string }> = [
      { key: "front", src: garment.front, alt: `${garment.title}, front` },
    ];
    if (garment.back) list.push({ key: "back", src: garment.back, alt: `${garment.title}, back` });
    if (garment.side) list.push({ key: "side", src: garment.side, alt: `${garment.title}, side` });
    return list;
  }, [garment.back, garment.front, garment.side, garment.title]);

  const scrollToSlide = useCallback((idx: number) => {
    const track = trackRef.current;
    const child = track?.children[idx] as HTMLElement | undefined;
    if (!track || !child) return;
    track.scrollTo({ left: Math.max(0, child.offsetLeft - (track.clientWidth - child.offsetWidth) / 2), behavior: prefersReducedMotion() ? "auto" : "smooth" });
    setSlideIdx(idx);
  }, []);

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onStep(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        onStep(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onStep]);

  const handleTrackScroll = () => {
    const track = trackRef.current;
    if (!track || slides.length <= 1) return;
    const center = track.scrollLeft + track.clientWidth / 2;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < track.children.length; i += 1) {
      const child = track.children[i] as HTMLElement;
      const dist = Math.abs(child.offsetLeft + child.offsetWidth / 2 - center);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setSlideIdx(best);
  };

  return (
    <>
      <div className="bsb-rs-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="bsb-rs-drawer bs-skin" role="region" aria-label={garment.title}>
        <span className="bsb-rs-drawer-handle" aria-hidden="true" />
        <div className="bsb-rs-drawer-head">
          <div className="bsb-rs-drawer-heading">
            <p className="bsb-rs-dlg-count">
              {pad2(index)} / {String(total).padStart(2, "0")}
            </p>
            {garment.brand ? <p className="bsb-rs-dlg-brand">{garment.brand}</p> : null}
            <h3 className="bsb-rs-dlg-title">{garment.title}</h3>
          </div>
          <button ref={closeRef} type="button" className="bsb-rs-dlg-close" onClick={onClose} aria-label="Close garment details">
            <CloseIcon />
          </button>
        </div>

        <div className="bsb-rs-drawer-body">
          <div className="bsb-rs-peek-wrap">
            <div
              ref={trackRef}
              className="bsb-rs-peek-track"
              data-multi={slides.length > 1 ? "" : undefined}
              onScroll={handleTrackScroll}
              aria-label="Product images"
            >
              {slides.map((s, i) => (
                <button
                  key={s.key}
                  type="button"
                  className="bsb-rs-peek-slide"
                  data-active={i === slideIdx ? "" : undefined}
                  aria-label={`View ${s.key} image`}
                  onClick={() => {
                    if (i !== slideIdx) scrollToSlide(i);
                  }}
                >
                  <img src={s.src} alt={s.alt} draggable={false} />
                </button>
              ))}
            </div>
            {slides.length > 1 ? (
              <div className="bsb-rs-peek-dots" aria-hidden="true">
                {slides.map((s, i) => (
                  <span key={s.key} className="bsb-rs-peek-dot" data-active={i === slideIdx ? "" : undefined} />
                ))}
              </div>
            ) : null}
          </div>

          <div className="bsb-rs-drawer-details">
            {showPrices ? (
              <p className="bsb-rs-dlg-price">
                <Price choice={choice} from={garment.price} onRequest={garment.priceOnRequest} />
              </p>
            ) : null}

            {!garment.priceOnRequest ? (
              <div className="bsb-rs-dlg-buy">
                <Options choice={choice} group={`rs-${garment.slug}`} />
              </div>
            ) : null}

            <div className="bsb-rs-drawer-cta">
              {garment.priceOnRequest ? (
                <a className="bsb-lb-action" data-primary="" href={`/products/${garment.slug}`}>
                  Ask for a price
                </a>
              ) : (
                <AddButton choice={choice} slug={garment.slug} onDone={onClose} />
              )}
            </div>

            {choice.product?.shortDescription ? <p className="bsb-rs-dlg-desc">{choice.product.shortDescription}</p> : null}
          </div>
        </div>

        {total > 1 ? (
          <div className="bsb-rs-drawer-foot">
            <button type="button" className="bsb-rs-step-btn" aria-label="Previous garment" onClick={() => onStep(-1)}>
              <ArrowLeft />
            </button>
            <button type="button" className="bsb-rs-step-btn" aria-label="Next garment" onClick={() => onStep(1)}>
              <ArrowRight />
            </button>
          </div>
        ) : null}
      </aside>
    </>
  );
}

/**
 * Rail Slider: garments hang from seamless auto-generated steel hooks along either a curved
 * catenary wire or a straight steel bar. Scrolling, dragging, or hovering drives realistic damped
 * pendulum sway across the whole rack so clothes swing back and forth and naturally settle.
 */
export function RailSliderClient({ model }: { model: RailSliderModel }) {
  const money = useMoney();
  const wireGradId = useId();
  const hookGradId = useId();
  const count = model.items.length;
  const maxSag = model.railStyle === "straight" || model.curveDepth === "flat" ? 0 : model.curveDepth === "deep" ? 96 : 54;
  const svgH = 100 + maxSag;

  const railRef = useRef<HTMLDivElement>(null);
  const itemEls = useRef<Array<HTMLButtonElement | null>>([]);
  const hookBackEls = useRef<Array<HTMLSpanElement | null>>([]);
  const hookFrontEls = useRef<Array<HTMLSpanElement | null>>([]);
  const [stageWidth, setStageWidth] = useState(1280);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);

  // Continuous physics state kept in refs for silky 60fps updates with zero React re-renders.
  const scrollRef = useRef(0);
  const targetRef = useRef(0);
  const velRef = useRef(0);
  const tiltRef = useRef<number[]>(model.items.map(() => 0));
  const tiltVelRef = useRef<number[]>(model.items.map(() => 0));
  const partRef = useRef<number[]>(model.items.map(() => 0));
  const rafRef = useRef<number | null>(null);
  const hoveredRef = useRef<number | null>(null);
  const widthRef = useRef(stageWidth);
  const maxSagRef = useRef(maxSag);
  const dragRef = useRef<{ startX: number; lastX: number; lastT: number; startScroll: number; moved: boolean; velocity: number } | null>(null);

  useEffect(() => {
    hoveredRef.current = hoveredIdx;
  }, [hoveredIdx]);
  useEffect(() => {
    widthRef.current = stageWidth;
  }, [stageWidth]);
  useEffect(() => {
    maxSagRef.current = maxSag;
  }, [maxSag]);

  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    const sync = () => setStageWidth(el.clientWidth || 1280);
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-size physics arrays safely when item count changes.
  useEffect(() => {
    if (tiltRef.current.length !== count) {
      tiltRef.current = model.items.map(() => 0);
      tiltVelRef.current = model.items.map(() => 0);
      partRef.current = model.items.map(() => 0);
    }
  }, [count, model.items]);

  const spacing = stageWidth < 640 ? 96 : stageWidth < 1024 ? 114 : 126;
  const wrapLoop = count >= 6;
  const totalSpan = count * spacing;

  const paint = useCallback(
    (scrollPos: number, dt: number) => {
      const w = widthRef.current;
      const sag = maxSagRef.current;
      const sp = w < 640 ? 96 : w < 1024 ? 114 : 126;
      const span = count * sp;
      const useLoop = count >= 6;
      const hov = hoveredRef.current;
      const calm = prefersReducedMotion();
      const vel = velRef.current;

      for (let i = 0; i < count; i += 1) {
        const el = itemEls.current[i];
        if (!el) continue;

        let relX: number;
        if (useLoop) {
          const centerOffset = i * sp - scrollPos;
          relX = (((centerOffset + span / 2) % span) + span) % span - span / 2;
        } else {
          const mid = ((count - 1) * sp) / 2;
          relX = i * sp - mid - scrollPos;
        }

        // Smooth rack parting when a garment is hovered so neighbors shift aside organically.
        let partTarget = 0;
        if (hov !== null && hov !== i) {
          const deltaIdx = useLoop ? ((((i - hov + count / 2) % count) + count) % count) - count / 2 : i - hov;
          const absD = Math.abs(deltaIdx);
          if (absD <= 3.5) {
            const push = w < 640 ? 34 : 74;
            partTarget = (deltaIdx < 0 ? -1 : 1) * push * Math.max(0.28, 1 - (absD - 1) * 0.24);
          }
        }
        const curPart = partRef.current[i] ?? 0;
        const partStep = calm ? partTarget - curPart : (partTarget - curPart) * Math.min(1, dt * 8.5);
        const nextPart = curPart + partStep;
        partRef.current[i] = nextPart;

        const screenX = w / 2 + relX + nextPart;
        const normX = screenX / w;
        const wireY = 26 + wireSagAt(normX, sag);

        // Gentle, unified damped harmonic sway (max ±5.5° so neighboring garments never overlap).
        let tilt = 0;
        if (!calm) {
          const isHov = hov === i;
          const naturalFreq = 20 + ((i * 7) % 4) * 1.4;
          const damping = 3.8 + ((i * 3) % 3) * 0.2;
          const phaseScale = 0.92 + ((i * 29) % 5) * 0.04;
          const partVel = dt > 0 ? partStep / dt : 0;
          const driveVel = vel + partVel * 0.4;
          const targetTilt = isHov ? 0 : Math.max(-5.5, Math.min(5.5, -driveVel * 0.009 * phaseScale));

          const curT = tiltRef.current[i] ?? 0;
          const curTV = Math.max(-16, Math.min(16, tiltVelRef.current[i] ?? 0));
          const acc = (targetTilt - curT) * naturalFreq - curTV * damping;
          const newTV = Math.max(-16, Math.min(16, curTV + acc * dt));
          const newT = Math.max(-5.5, Math.min(5.5, curT + newTV * dt));
          tiltRef.current[i] = newT;
          tiltVelRef.current[i] = newTV;
          tilt = newT;
        }

        const visible = screenX > -220 && screenX < w + 220;
        // Anchor top at wireY - 11 so wire centerline passes right through y = 11 inside the hook loop,
        // keeping the top arch snugly above the rail without riding too high.
        const tf = `translate3d(${(screenX - w / 2).toFixed(1)}px, ${(wireY - 11).toFixed(1)}px, 0) rotate(${tilt.toFixed(2)}deg)`;
        const op = visible ? "1" : "0";
        const zGarment = hov === i ? "26" : String(6 + Math.round((1 - Math.abs(normX - 0.5)) * 4));
        const zHookFront = hov === i ? "32" : "18";

        el.style.transform = tf;
        el.style.opacity = op;
        el.style.pointerEvents = visible ? "auto" : "none";
        el.style.zIndex = zGarment;

        const hb = hookBackEls.current[i];
        if (hb) {
          hb.style.transform = tf;
          hb.style.opacity = op;
        }
        const hf = hookFrontEls.current[i];
        if (hf) {
          hf.style.transform = tf;
          hf.style.opacity = op;
          hf.style.zIndex = zHookFront;
        }
      }
    },
    [count],
  );

  const ensureLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.04, Math.max(0.004, (now - last) / 1000));
      last = now;

      if (!dragRef.current) {
        if (prefersReducedMotion()) {
          scrollRef.current = targetRef.current;
          velRef.current = 0;
        } else {
          // Smooth spring glide that decelerates gracefully into place.
          const disp = targetRef.current - scrollRef.current;
          const k = 34;
          const damp = 10.2;
          const acc = disp * k - velRef.current * damp;
          velRef.current += acc * dt;
          scrollRef.current += velRef.current * dt;
          if (Math.abs(disp) < 0.2 && Math.abs(velRef.current) < 1) {
            scrollRef.current = targetRef.current;
            velRef.current = 0;
          }
        }
      }

      paint(scrollRef.current, dt);

      const anyActive =
        dragRef.current !== null ||
        Math.abs(velRef.current) > 0.5 ||
        Math.abs(targetRef.current - scrollRef.current) > 0.25 ||
        tiltRef.current.some((t, i) => Math.abs(t) > 0.05 || Math.abs(tiltVelRef.current[i] ?? 0) > 0.1) ||
        partRef.current.some((p) => Math.abs(p) > 0.2) ||
        hoveredRef.current !== null;

      if (anyActive) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        // Snap tiny residuals strictly to 0° so garments rest perfectly plumb.
        for (let i = 0; i < count; i += 1) {
          tiltRef.current[i] = 0;
          tiltVelRef.current[i] = 0;
          partRef.current[i] = 0;
        }
        paint(scrollRef.current, 0);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [count, paint]);

  // Repaint on style/curve/width/hover change, and ripple a subtle sway across neighbors when hovering!
  const prevHoverRef = useRef<number | null>(null);
  useEffect(() => {
    const prev = prevHoverRef.current;
    prevHoverRef.current = hoveredIdx;
    if (hoveredIdx !== null && hoveredIdx !== prev && !prefersReducedMotion()) {
      for (let i = 0; i < count; i += 1) {
        if (i === hoveredIdx) continue;
        const deltaIdx = wrapLoop ? ((((i - hoveredIdx + count / 2) % count) + count) % count) - count / 2 : i - hoveredIdx;
        if (Math.abs(deltaIdx) <= 3.5) {
          // Gentle ripple impulse as if touching one hanger softly nudges neighboring garments along the rack.
          const impulse = (deltaIdx < 0 ? 1 : -1) * Math.max(2, 7 - Math.abs(deltaIdx) * 1.5);
          tiltVelRef.current[i] = Math.max(-16, Math.min(16, (tiltVelRef.current[i] ?? 0) + impulse));
        }
      }
    }
    paint(scrollRef.current, 0.016);
    ensureLoop();
  }, [hoveredIdx, stageWidth, maxSag, count, wrapLoop, paint, ensureLoop]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    },
    [],
  );

  // Gentle unified pendulum breeze when the page scrolls past the rail (same phase so garments never overlap).
  useEffect(() => {
    let lastY = window.scrollY;
    let lastT = performance.now();
    const onScroll = () => {
      if (prefersReducedMotion()) return;
      const now = performance.now();
      const dt = Math.max(16, now - lastT);
      const vy = (window.scrollY - lastY) / (dt / 1000);
      lastY = window.scrollY;
      lastT = now;
      if (Math.abs(vy) < 60) return;
      const push = Math.max(-4.5, Math.min(4.5, vy * 0.004));
      for (let i = 0; i < count; i += 1) {
        const phase = 0.9 + ((i * 19) % 5) * 0.05;
        tiltVelRef.current[i] = Math.max(-16, Math.min(16, (tiltVelRef.current[i] ?? 0) + push * phase));
      }
      ensureLoop();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [count, ensureLoop]);

  const nudge = useCallback(
    (dir: 1 | -1) => {
      const step = spacing * 2.5;
      if (wrapLoop) {
        targetRef.current += dir * step;
      } else {
        const max = Math.max(0, (totalSpan - stageWidth * 0.7) / 2);
        targetRef.current = Math.max(-max, Math.min(max, targetRef.current + dir * step));
      }
      // Subtle unified sway ripple across the rack on arrow clicks (clamped so hoodies never collide).
      if (!prefersReducedMotion()) {
        for (let i = 0; i < count; i += 1) {
          tiltVelRef.current[i] = Math.max(-16, Math.min(16, (tiltVelRef.current[i] ?? 0) - dir * (5.5 + (i % 3) * 1.2)));
        }
      }
      ensureLoop();
    },
    [count, ensureLoop, spacing, stageWidth, totalSpan, wrapLoop],
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
    if (!horiz) return;
    e.preventDefault();
    const next = targetRef.current + horiz * 1.1;
    if (wrapLoop) {
      targetRef.current = next;
    } else {
      const max = Math.max(0, (totalSpan - stageWidth * 0.5) / 2);
      targetRef.current = Math.max(-max, Math.min(max, next));
    }
    velRef.current = Math.max(-900, Math.min(900, velRef.current + horiz * 5.5));
    setHoveredIdx(null);
    ensureLoop();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || count <= 1) return;
    dragRef.current = {
      startX: e.clientX,
      lastX: e.clientX,
      lastT: performance.now(),
      startScroll: scrollRef.current,
      moved: false,
      velocity: 0,
    };
    setDragging(false);
    ensureLoop();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < 6) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
      setHoveredIdx(null);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    const now = performance.now();
    const dt = Math.max(0.008, (now - d.lastT) / 1000);
    const v = -(e.clientX - d.lastX) / dt;
    d.velocity = v;
    d.lastX = e.clientX;
    d.lastT = now;

    const next = d.startScroll - dx;
    scrollRef.current = wrapLoop ? next : Math.max(-totalSpan * 0.55, Math.min(totalSpan * 0.55, next));
    targetRef.current = scrollRef.current;
    velRef.current = v;
  };

  const handlePointerUp = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    if (!d.moved) return;
    setDragging(false);
    const momentum = Math.max(-520, Math.min(520, d.velocity * 0.3));
    targetRef.current = wrapLoop
      ? scrollRef.current + momentum
      : Math.max(-Math.max(0, totalSpan / 2 - stageWidth * 0.2), Math.min(Math.max(0, totalSpan / 2 - stageWidth * 0.2), scrollRef.current + momentum));
    ensureLoop();
  };

  const activeGarment = hoveredIdx !== null ? model.items[hoveredIdx] : undefined;
  const openGarment = openIdx !== null ? model.items[openIdx] : undefined;

  const rootClasses = [
    "bsb bs-block-rail-slider bsb-rs",
    `bsb-rs-bg-${model.background}`,
    model.railStyle === "straight" ? "bsb-rs-straight" : "bsb-rs-curved",
    model.imageBlend === "multiply" && model.background !== "dark" ? "bsb-rs-blend" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section className={rootClasses} data-open={openGarment ? "" : undefined} aria-label={`${model.heading} ${model.headingAccent}`.trim() || "Clothing rail slider"}>
      <div className="bsb-rs-head">
        {model.eyebrow ? <p className="bsb-rs-eyebrow">{model.eyebrow}</p> : null}
        <h2 className="bsb-rs-heading">
          {model.heading} {model.headingAccent ? <span className="bsb-rs-accent">{model.headingAccent}</span> : null}
        </h2>
      </div>

      <div
        ref={railRef}
        className="bsb-rs-stage"
        data-dragging={dragging ? "" : undefined}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onLostPointerCapture={handlePointerUp}
        onPointerLeave={() => {
          if (!dragRef.current) setHoveredIdx(null);
        }}
        onDragStart={(e) => e.preventDefault()}
      >
        {/* Shared SVG gradient defs for seamless hooks */}
        <svg className="bsb-rs-defs" width="0" height="0" aria-hidden="true">
          <defs>
            <linearGradient id={hookGradId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#666970" />
              <stop offset="45%" stopColor="#d8dbe0" />
              <stop offset="100%" stopColor="#70747c" />
            </linearGradient>
          </defs>
        </svg>

        {/* Rear hook tips rendered BEHIND the wire so the rail physically hides the backside */}
        {model.items.map((item, i) => (
          <span
            key={`hb-${item.id}`}
            ref={(el) => {
              hookBackEls.current[i] = el;
            }}
            className="bsb-rs-hook-layer bsb-rs-hook-layer-back"
            aria-hidden="true"
          >
            <SteelHookBack gradId={hookGradId} />
          </span>
        ))}

        {/* Brushed steel curved catenary wire OR straight bar (explicit pixel height keeps 1:1 Y mapping at all viewports) */}
        <svg className="bsb-rs-wire" viewBox={`0 0 1440 ${svgH}`} preserveAspectRatio="none" style={{ height: `${svgH}px` }} aria-hidden="true">
          <defs>
            <linearGradient id={wireGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#d8dae0" />
              <stop offset="40%" stopColor="#a0a4ad" />
              <stop offset="82%" stopColor="#676b73" />
              <stop offset="100%" stopColor="#9498a1" />
            </linearGradient>
          </defs>
          <path d={`M 0 26 Q 720 ${26 + maxSag * 2} 1440 26`} fill="none" stroke="rgb(0 0 0 / 0.1)" strokeWidth="5.5" strokeLinecap="butt" vectorEffect="non-scaling-stroke" transform="translate(0 1.2)" />
          <path d={`M 0 26 Q 720 ${26 + maxSag * 2} 1440 26`} fill="none" stroke={`url(#${wireGradId})`} strokeWidth="5.5" strokeLinecap="butt" vectorEffect="non-scaling-stroke" />
        </svg>

        {model.items.map((item, i) => {
          const isHov = hoveredIdx === i;
          return (
            <button
              key={item.id}
              ref={(el) => {
                itemEls.current[i] = el;
              }}
              type="button"
              className="bsb-rs-item"
              data-turned={isHov ? "" : undefined}
              aria-haspopup="dialog"
              aria-label={`View ${item.title}${model.showPrices && !item.priceOnRequest ? `, ${money(item.price)}` : ""}`}
              onMouseEnter={() => {
                if (!dragRef.current?.moved) setHoveredIdx(i);
              }}
              onFocus={() => setHoveredIdx(i)}
              onBlur={() => setHoveredIdx((cur) => (cur === i ? null : cur))}
              onClick={() => {
                if (!dragRef.current?.moved) setOpenIdx(i);
              }}
            >
              <span className="bsb-rs-art">
                <img className={item.side ? "bsb-rs-side" : "bsb-rs-side bsb-rs-narrow"} src={item.side ?? item.front} alt="" loading="lazy" draggable={false} />
                <img className="bsb-rs-front" src={item.front} alt="" loading="lazy" draggable={false} />
              </span>
            </button>
          );
        })}

        {/* Opaque brushed-steel front hook arches seated outside multiply blend so they never muddy into the rail */}
        {model.items.map((item, i) => (
          <span
            key={`hf-${item.id}`}
            ref={(el) => {
              hookFrontEls.current[i] = el;
            }}
            className="bsb-rs-hook-layer bsb-rs-hook-layer-front"
            aria-hidden="true"
          >
            <SteelHookFront gradId={hookGradId} />
          </span>
        ))}

        {count > 3 ? (
          <>
            <button
              type="button"
              className="bsb-rs-nav"
              data-dir="prev"
              aria-label="Slide rail left"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                nudge(-1);
              }}
            >
              <ArrowLeft />
            </button>
            <button
              type="button"
              className="bsb-rs-nav"
              data-dir="next"
              aria-label="Slide rail right"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                nudge(1);
              }}
            >
              <ArrowRight />
            </button>
          </>
        ) : null}
      </div>

      <div className="bsb-rs-foot">
        <div className="bsb-rs-foot-left" role="status" aria-live="polite">
          {activeGarment ? (
            <div className="bsb-rs-active-meta">
              <strong className="bsb-rs-active-title">{activeGarment.title}</strong>
              {model.showPrices ? <span className="bsb-rs-active-price">{activeGarment.priceOnRequest ? "Price on request" : money(activeGarment.price)}</span> : null}
            </div>
          ) : (
            <p className="bsb-rs-hint">{model.hintText}</p>
          )}
        </div>

        <div className="bsb-rs-foot-right">
          {model.caption ? <p className="bsb-rs-caption">{model.caption}</p> : null}
          {model.ctaLabel && model.ctaHref ? (
            <a className="bsb-rs-cta" href={model.ctaHref}>
              <span>{model.ctaLabel}</span>
              <ArrowRight />
            </a>
          ) : null}
        </div>
      </div>

      {openGarment ? (
        <GarmentDrawer
          key={openGarment.id}
          garment={openGarment}
          index={openIdx ?? 0}
          total={count}
          showPrices={model.showPrices}
          onStep={(dir) => setOpenIdx((i) => ((i ?? 0) + dir + count) % count)}
          onClose={() => setOpenIdx(null)}
        />
      ) : null}
    </section>
  );
}
