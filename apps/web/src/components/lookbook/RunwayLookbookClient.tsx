"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { RunwayLookbookModel, RunwayLookbookProduct } from "@bs/blocks";
import { addVariantToCart } from "@/components/product/AddToCartButton.tsx";
import { useMoney } from "@/components/market/MarketProvider.tsx";
import { AddButton, openCart, Options, Price, useChoice, type Choice } from "./chooser.tsx";

const wrapIndex = (idx: number, count: number) => ((idx % count) + count) % count;

/** Shortest signed modular offset from `center` to `index` in a ring of length `count`. */
function ringOffset(index: number, pos: number, count: number): number {
  if (count <= 1) return 0;
  let d = index - pos;
  const half = count / 2;
  while (d > half) d -= count;
  while (d < -half) d += count;
  return d;
}

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const pad2 = (n: number) => String(n + 1).padStart(2, "0");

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

const PauseIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
    <rect x="6" y="5" width="3.5" height="14" rx="0.75" />
    <rect x="14.5" y="5" width="3.5" height="14" rx="0.75" />
  </svg>
);

const PlayIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
    <path d="M8 5.2v13.6L19 12z" />
  </svg>
);

const PlusIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

interface ItemState {
  variantId: string | null;
  price: number;
  soldOut: boolean;
}

/** One product row inside the "In this look" panel with inline option picker and hover/pin sync. */
function LookCard({
  product,
  index,
  active,
  panelOpen,
  expanded,
  showPrices,
  onToggleExpand,
  onHover,
  onChoice,
  onDone,
}: {
  product: RunwayLookbookProduct;
  index: number;
  active: boolean;
  panelOpen: boolean;
  expanded: boolean;
  showPrices: boolean;
  onToggleExpand(slug: string): void;
  onHover(slug: string | null): void;
  onChoice(slug: string, state: ItemState): void;
  onDone(): void;
}) {
  const choice: Choice = useChoice(product.slug);
  const rowRef = useRef<HTMLLIElement>(null);
  const variantId = choice.variant?.id ?? null;
  const effectivePrice = choice.variant?.price ?? product.price;
  const soldOut = !choice.loading && !choice.failed && !(choice.product?.quickAdd.variants ?? []).some((v) => v.inStock);

  useEffect(() => {
    onChoice(product.slug, { variantId, price: effectivePrice, soldOut });
  }, [onChoice, product.slug, variantId, effectivePrice, soldOut]);

  // Only scroll vertically inside the open panel list — never call scrollIntoView(), which can scroll the hidden
  // closed drawer into view horizontally and push the entire Runway stage off-screen.
  useEffect(() => {
    if (!active || !panelOpen) return;
    const row = rowRef.current;
    const list = row?.parentElement;
    if (!row || !list) return;
    const rowTop = row.offsetTop;
    const rowBottom = rowTop + row.offsetHeight;
    const behavior = prefersReducedMotion() ? "auto" : "smooth";
    if (rowTop < list.scrollTop) {
      list.scrollTo({ top: Math.max(0, rowTop - 8), behavior });
    } else if (rowBottom > list.scrollTop + list.clientHeight) {
      list.scrollTo({ top: rowBottom - list.clientHeight + 8, behavior });
    }
  }, [active, panelOpen]);

  const singleVariant = !choice.loading && !choice.failed && (choice.product?.quickAdd.variants?.length ?? 0) === 1;
  const [quickBusy, setQuickBusy] = useState(false);

  async function handlePlus() {
    if (product.priceOnRequest || soldOut) {
      onToggleExpand(product.slug);
      return;
    }
    if (singleVariant && choice.variant) {
      setQuickBusy(true);
      try {
        await addVariantToCart(choice.variant.id, 1);
        onDone();
        openCart();
      } catch {
        onToggleExpand(product.slug);
      } finally {
        setQuickBusy(false);
      }
      return;
    }
    onToggleExpand(product.slug);
  }

  return (
    <li
      ref={rowRef}
      className="bsb-rw-card"
      data-active={active ? "" : undefined}
      style={{ "--ci": index } as CSSProperties}
      onMouseEnter={() => onHover(product.slug)}
      onMouseLeave={() => onHover(null)}
    >
      <div className="bsb-rw-card-top" data-no-img={product.image ? undefined : ""}>
        {product.image ? (
          <a className="bsb-rw-card-thumb" href={`/products/${product.slug}`} tabIndex={-1} aria-hidden="true">
            <img src={product.image} alt="" loading="lazy" />
            <span className="bsb-rw-card-badge">{index + 1}</span>
          </a>
        ) : null}
        <div className="bsb-rw-card-meta">
          {product.brand ? <p className="bsb-rw-card-brand">{product.brand}</p> : null}
          <a className="bsb-rw-card-title" href={`/products/${product.slug}`}>
            {product.title}
          </a>
          {showPrices ? (
            <p className="bsb-rw-card-price">
              <Price choice={choice} from={product.price} onRequest={product.priceOnRequest} />
            </p>
          ) : null}
        </div>
        {product.priceOnRequest ? (
          <a className="bsb-rw-plus" href={`/products/${product.slug}`} aria-label={`Ask price for ${product.title}`}>
            <ArrowRight />
          </a>
        ) : (
          <button
            type="button"
            className="bsb-rw-plus"
            aria-label={expanded ? `Hide options for ${product.title}` : singleVariant ? `Add ${product.title} to cart` : `Choose options for ${product.title}`}
            aria-expanded={singleVariant ? undefined : expanded}
            disabled={!expanded && (quickBusy || soldOut)}
            onClick={() => void handlePlus()}
          >
            <PlusIcon />
          </button>
        )}
      </div>
      {expanded && !product.priceOnRequest ? (
        <div className="bsb-rw-card-expand">
          <Options choice={choice} group={`rw-${product.slug}`} />
          <AddButton choice={choice} slug={product.slug} onDone={onDone} />
        </div>
      ) : null}
    </li>
  );
}

/**
 * Runway Lookbook: depth-of-field circular look carousel with spring physics,
 * smooth drag/momentum, click-to-focus choreographed split view, numbered interactive
 * pins synchronized with the sliding "In this look" panel, and WCAG 2.2.2 autoplay controls.
 */
export function RunwayLookbookClient({ model }: { model: RunwayLookbookModel }) {
  const money = useMoney();
  const count = model.looks.length;
  const stageRef = useRef<HTMLDivElement>(null);
  const pinLayerRef = useRef<HTMLDivElement>(null);
  const lookEls = useRef<Array<HTMLDivElement | null>>([]);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [activePin, setActivePin] = useState<string | null>(null);
  const [expandedSlug, setExpandedSlug] = useState<string | null>(null);
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focusedWithin, setFocusedWithin] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [stageWidth, setStageWidth] = useState(1200);
  const [dragging, setDragging] = useState(false);
  const [choices, setChoices] = useState<Record<string, ItemState>>({});
  const [addAllBusy, setAddAllBusy] = useState(false);
  const [addAllMsg, setAddAllMsg] = useState<string | null>(null);

  // Continuous spring state kept in refs so dragging & settling run smoothly at 60fps without React re-renders.
  const posRef = useRef(0);
  const targetRef = useRef(0);
  const velRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const dragRef = useRef<{ startX: number; lastX: number; lastT: number; startPos: number; moved: boolean; velocity: number } | null>(null);
  const openRef = useRef(open);
  const depthBlurRef = useRef(model.depthBlur);
  const displayStyleRef = useRef(model.displayStyle);
  const stageWidthRef = useRef(stageWidth);

  useEffect(() => {
    openRef.current = open;
  }, [open]);
  useEffect(() => {
    depthBlurRef.current = model.depthBlur;
  }, [model.depthBlur]);
  useEffect(() => {
    displayStyleRef.current = model.displayStyle;
  }, [model.displayStyle]);
  useEffect(() => {
    stageWidthRef.current = stageWidth;
  }, [stageWidth]);

  // Detect reduced motion preference and document visibility.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncMq = () => setReducedMotion(mq.matches);
    const syncVis = () => setTabHidden(document.hidden);
    syncMq();
    syncVis();
    mq.addEventListener("change", syncMq);
    document.addEventListener("visibilitychange", syncVis);
    return () => {
      mq.removeEventListener("change", syncMq);
      document.removeEventListener("visibilitychange", syncVis);
    };
  }, []);

  // Track stage width for proportional horizontal spacing across desktop, tablet, and 375px phones.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const sync = () => setStageWidth(el.clientWidth || 1200);
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Apply GPU transforms, depth-of-field blur, z-index, and opacity to every look node for the current `pos`.
  const paint = useCallback(
    (pos: number) => {
      const w = stageWidthRef.current;
      const isOpen = openRef.current;
      const isReduced = prefersReducedMotion();
      const useBlur = depthBlurRef.current && !isReduced;
      const isQueue = displayStyleRef.current === "queue";
      const compact = w < 640;
      const step1 = compact ? w * 0.44 : Math.min(w * 0.27, 240);
      const step2 = compact ? w * 0.72 : Math.min(w * 0.44, 415);

      let pinX = 0;
      let pinY = 0;
      let pinScale = compact ? 0.92 : 1.02;
      let pinOpacity = 1;

      const activeIdx = wrapIndex(Math.round(pos), count);

      if (isQueue) {
        // Classic queue: diagonal perspective lineup receding back-right on desktop, back-left on mobile.
        // Measure the real rendered model width so the lead character is ALWAYS fully contained at every viewport size.
        const sampleW = lookEls.current[0]?.offsetWidth || Math.min(w * 0.48, 360);
        const leadScale = isOpen ? 1.0 : 1.04;
        const maxLeftOffset = Math.max(0, w * 0.5 - sampleW * leadScale * 0.5 - 20);
        const leadDesktopX = isOpen ? -Math.min(maxLeftOffset, Math.min(w * 0.14, 145)) : -Math.min(maxLeftOffset, Math.min(w * 0.23, 275));
        const maxRightOffset = Math.max(0, w * 0.5 - sampleW * 0.96 * 0.5 - 16);
        const leadMobileX = Math.min(maxRightOffset, w * 0.2);
        const unitStep = compact ? w * 0.34 : Math.min(w * 0.145, 195);

        for (let i = 0; i < count; i += 1) {
          const el = lookEls.current[i];
          if (!el) continue;
          // Forward queue distance: [ -1, count - 1 ), wrapping smoothly as the front model exits forward-left.
          let qd = (((i - pos) % count) + count) % count;
          if (qd > count - 1) qd -= count;

          let x: number;
          let y: number;
          let scale: number;
          let opacity: number;
          let blur: number;
          let z: number;

          if (qd < 0) {
            // Exiting lead model glides forward past the lens and fades away.
            const t = Math.min(1, -qd);
            x = compact ? leadMobileX + t * w * 0.42 : leadDesktopX - t * Math.min(w * 0.28, 300);
            y = t * 18;
            scale = (compact ? 0.96 : 1.04) + t * 0.14;
            opacity = Math.max(0, 1 - t * 1.45);
            blur = useBlur ? t * 3.5 : 0;
            z = 26;
          } else {
            // Smooth perspective recession curve: spacing tightens naturally with depth.
            const depthDist = unitStep * (qd * 0.94 - qd * qd * 0.055);
            x = compact ? leadMobileX - depthDist * 0.95 : leadDesktopX + depthDist * (isOpen ? 0.92 : 1.02);
            y = -Math.min(compact ? 110 : 145, qd * (compact ? 25 : isOpen ? 24 : 30));
            scale = Math.max(0.36, (compact ? 0.96 : isOpen ? 1.0 : 1.04) * Math.pow(compact ? 0.78 : 0.81, qd));
            opacity = isOpen && !compact ? Math.max(0, qd <= 3.6 ? 0.92 - qd * 0.18 : 0) : qd <= 4.5 ? Math.max(0.24, 1 - qd * 0.12) : Math.max(0, 0.46 * (1 - (qd - 4.5)));
            blur = useBlur ? Math.min(3.4, qd * 0.68) : 0;
            z = Math.max(1, 24 - Math.round(qd * 3));
          }

          el.style.transform = `translate3d(calc(-50% + ${x.toFixed(1)}px), ${y.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
          el.style.opacity = opacity.toFixed(3);
          el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "";
          el.style.zIndex = String(z);
          el.style.pointerEvents = opacity > 0.18 ? "auto" : "none";

          if (i === activeIdx) {
            pinX = x;
            pinY = y;
            pinScale = scale;
            pinOpacity = Math.max(0, 1 - Math.abs(qd) * 2.4);
          }
        }
      } else {
        for (let i = 0; i < count; i += 1) {
          const el = lookEls.current[i];
          if (!el) continue;
          const d = ringOffset(i, pos, count);
          const abs = Math.abs(d);
          const sign = d < 0 ? -1 : 1;

          let x: number;
          let y: number;
          let scale: number;
          let opacity: number;
          let blur: number;
          let z: number;

          if (isOpen) {
            // Focus mode: center look stands crisply in place; neighboring looks dissolve smoothly to the side.
            if (abs < 0.01) {
              x = 0;
              y = 0;
              scale = compact ? 0.92 : 1.02;
              opacity = 1;
              blur = 0;
              z = 12;
            } else {
              x = sign * (compact ? w * 0.78 : Math.min(w * 0.42, 420)) * Math.min(abs, 1.8);
              y = -18 * Math.min(abs, 1);
              scale = Math.max(0.76, 1 - abs * 0.14);
              opacity = Math.max(0, 1 - abs * 1.45);
              blur = useBlur ? Math.min(6, abs * 5) : 0;
              z = Math.max(1, 10 - Math.round(abs * 3));
            }
          } else {
            // Runway stage mode: layered perspective arc with smooth falloff.
            if (abs <= 1) {
              x = sign * step1 * abs;
              y = -20 * abs;
              scale = 1 - 0.17 * abs;
              opacity = 1 - 0.1 * abs;
              blur = useBlur ? 1.8 * abs : 0;
            } else if (abs <= 2) {
              const t = abs - 1;
              x = sign * (step1 + (step2 - step1) * t);
              y = -20 - 16 * t;
              scale = 0.83 - 0.17 * t;
              opacity = 0.9 - 0.36 * t;
              blur = useBlur ? 1.8 + 2.8 * t : 0;
            } else {
              const t = Math.min(1, abs - 2);
              x = sign * (step2 + 95 * t);
              y = -36 - 10 * t;
              scale = 0.66 - 0.1 * t;
              opacity = Math.max(0, 0.54 * (1 - t));
              blur = useBlur ? 4.6 + 3.4 * t : 0;
            }
            z = Math.max(1, 10 - Math.round(abs * 2.5));
          }

          el.style.transform = `translate3d(calc(-50% + ${x.toFixed(1)}px), ${y.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
          el.style.opacity = opacity.toFixed(3);
          el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "";
          el.style.zIndex = String(z);
          el.style.pointerEvents = opacity > 0.18 ? "auto" : "none";

          if (i === activeIdx) {
            pinX = x;
            pinY = y;
            pinScale = scale;
            pinOpacity = Math.max(0, 1 - abs * 2.4);
          }
        }
      }

      if (pinLayerRef.current) {
        pinLayerRef.current.style.transform = `translate3d(calc(-50% + ${pinX.toFixed(1)}px), ${pinY.toFixed(1)}px, 0) scale(${pinScale.toFixed(4)})`;
        pinLayerRef.current.style.opacity = pinOpacity.toFixed(3);
      }
    },
    [count],
  );

  // Spring physics loop: silky critically damped motion toward `targetRef`.
  const runSpring = useCallback(() => {
    if (rafRef.current !== null) return;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (prefersReducedMotion()) {
        posRef.current = targetRef.current;
        velRef.current = 0;
        paint(posRef.current);
        rafRef.current = null;
        return;
      }

      if (!dragRef.current) {
        const stiffness = 135;
        const damping = 21;
        const disp = targetRef.current - posRef.current;
        const accel = disp * stiffness - velRef.current * damping;
        velRef.current += accel * dt;
        posRef.current += velRef.current * dt;

        if (Math.abs(disp) < 0.001 && Math.abs(velRef.current) < 0.002) {
          posRef.current = targetRef.current;
          velRef.current = 0;
          paint(posRef.current);
          rafRef.current = null;
          return;
        }
      }

      paint(posRef.current);
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
  }, [paint]);

  // Repaint whenever layout mode, displayStyle, depthBlur, or width changes.
  useEffect(() => {
    paint(posRef.current);
  }, [open, model.displayStyle, model.depthBlur, stageWidth, paint]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const goTo = useCallback(
    (index: number, announce = true) => {
      if (count <= 0) return;
      const normalized = wrapIndex(index, count);
      const currentWrapped = wrapIndex(Math.round(targetRef.current), count);
      let delta = normalized - currentWrapped;
      if (count > 2) {
        if (delta > count / 2) delta -= count;
        if (delta < -count / 2) delta += count;
      }
      targetRef.current += delta;
      setActive(normalized);
      setActivePin(null);
      setExpandedSlug(null);
      setAddAllMsg(null);
      setChoices({});
      if (announce) {
        const lk = model.looks[normalized];
        setAnnouncement(`Look ${normalized + 1} of ${count}${lk?.title ? `: ${lk.title}` : ""}`);
      }
      runSpring();
    },
    [count, model.looks, runSpring],
  );

  const stepBy = useCallback(
    (dir: 1 | -1) => {
      if (count <= 1) return;
      targetRef.current += dir;
      const next = wrapIndex(Math.round(targetRef.current), count);
      setActive(next);
      setActivePin(null);
      setExpandedSlug(null);
      setAddAllMsg(null);
      setChoices({});
      const lk = model.looks[next];
      setAnnouncement(`Look ${next + 1} of ${count}${lk?.title ? `: ${lk.title}` : ""}`);
      runSpring();
    },
    [count, model.looks, runSpring],
  );

  const openLook = useCallback((idx: number, pinSlug?: string, triggerEl?: HTMLButtonElement | null) => {
    if (triggerEl) triggerRef.current = triggerEl;
    setOpen(true);
    setActivePin(pinSlug ?? null);
    setExpandedSlug(pinSlug ?? null);
    setAddAllMsg(null);
    const normalized = wrapIndex(idx, count);
    if (normalized !== active) goTo(normalized, false);
    requestAnimationFrame(() => closeBtnRef.current?.focus({ preventScroll: true }));
  }, [active, count, goTo]);

  const closeLook = useCallback(() => {
    setOpen(false);
    setActivePin(null);
    setExpandedSlug(null);
    setAddAllMsg(null);
    requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }, []);

  // Autoplay: respects WCAG 2.2.2 user pause, open panel, hover, focus, hidden tab, and reduced motion.
  const autoplayActive = model.autoplay && count > 1 && !reducedMotion && !userPaused;
  const pausedTemporarily = open || hovered || focusedWithin || tabHidden || dragging;

  useEffect(() => {
    if (!autoplayActive || pausedTemporarily) return;
    const id = setTimeout(() => stepBy(1), model.interval * 1000);
    return () => clearTimeout(id);
  }, [autoplayActive, pausedTemporarily, active, model.interval, stepBy]);

  // Escape closes Focus Mode cleanly.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeLook();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeLook]);

  const currentLook = model.looks[active] ?? model.looks[0];
  const reportChoice = useMemo(
    () => (slug: string, state: ItemState) =>
      setChoices((prev) => {
        const cur = prev[slug];
        if (cur && cur.variantId === state.variantId && cur.price === state.price && cur.soldOut === state.soldOut) return prev;
        return { ...prev, [slug]: state };
      }),
    [],
  );

  // Real catalog total of currently buyable items in the active look (no invented checkout discounts).
  const lookProducts = currentLook?.products ?? [];
  const buyableProducts = lookProducts.filter((p) => !p.priceOnRequest && !choices[p.slug]?.soldOut);
  const lookTotal = buyableProducts.reduce((sum, p) => sum + (choices[p.slug]?.price ?? p.price), 0);
  const readyVariantIds = buyableProducts.flatMap((p) => choices[p.slug]?.variantId ?? []);
  const allReady = buyableProducts.length > 0 && readyVariantIds.length === buyableProducts.length;
  const hasPricedItems = lookProducts.some((p) => !p.priceOnRequest);
  const readySummary =
    buyableProducts.length === 0
      ? "Currently sold out"
      : allReady
        ? buyableProducts.length === lookProducts.length
          ? buyableProducts.length === 1
            ? "1 piece ready"
            : `All ${buyableProducts.length} pieces ready`
          : `${readyVariantIds.length} of ${lookProducts.length} available ready`
        : "Select options to add full look";

  async function addFullLook() {
    if (!buyableProducts.length) return;
    if (!allReady) {
      // Gently expand the first item that still needs an option selected.
      const missing = buyableProducts.find((p) => !choices[p.slug]?.variantId);
      if (missing) {
        setExpandedSlug(missing.slug);
        setActivePin(missing.slug);
      }
      return;
    }
    setAddAllBusy(true);
    setAddAllMsg(null);
    let added = 0;
    try {
      for (const variantId of readyVariantIds) {
        await addVariantToCart(variantId, 1);
        added += 1;
      }
      closeLook();
      openCart();
    } catch (err) {
      setAddAllMsg(`${added} of ${readyVariantIds.length} added. ${err instanceof Error ? err.message : "Could not add the rest."}`);
    } finally {
      setAddAllBusy(false);
    }
  }

  // Pointer drag tracking with velocity-aware flick snapping.
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || count <= 1) return;
    const target = e.target as HTMLElement;
    if (target.closest(".bsb-rw-pin")) return;
    dragRef.current = {
      startX: e.clientX,
      lastX: e.clientX,
      lastT: performance.now(),
      startPos: posRef.current,
      moved: false,
      velocity: 0,
    };
    velRef.current = 0;
    setDragging(false);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < 8) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable.
      }
    }
    const now = performance.now();
    const dt = Math.max(1, now - d.lastT);
    const dragScale = Math.max(180, Math.min(stageWidthRef.current * 0.3, 300));
    d.velocity = -(e.clientX - d.lastX) / dragScale / (dt / 1000);
    d.lastX = e.clientX;
    d.lastT = now;

    posRef.current = d.startPos - dx / dragScale;
    paint(posRef.current);
  };

  const handlePointerUp = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    if (!d.moved) return;
    setDragging(false);
    // Project release velocity slightly forward so quick flicks advance cleanly.
    const projected = posRef.current + Math.max(-1.2, Math.min(1.2, d.velocity * 0.16));
    targetRef.current = Math.round(projected);
    velRef.current = d.velocity * 0.65;
    const next = wrapIndex(targetRef.current, count);
    if (next !== active) {
      setActive(next);
      setActivePin(null);
      setExpandedSlug(null);
      setAddAllMsg(null);
      setChoices({});
      const lk = model.looks[next];
      setAnnouncement(`Look ${next + 1} of ${count}${lk?.title ? `: ${lk.title}` : ""}`);
    }
    runSpring();
  };

  const isQueue = model.displayStyle === "queue";
  const rootClasses = [
    "bsb bs-block-runway-lookbook bsb-rw",
    `bsb-rw-style-${model.displayStyle}`,
    `bsb-rw-bg-${model.background}`,
    `bsb-rw-h-${model.heightMode}`,
    model.imageBlend === "multiply" && model.background !== "dark" ? "bsb-rw-blend" : "",
    model.depthBlur ? "bsb-rw-depth" : "",
    model.floorShadow ? "bsb-rw-shadow" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section
      className={rootClasses}
      style={{ "--rw-interval": `${model.interval}s` } as CSSProperties}
      data-open={open ? "" : undefined}
      data-playing={autoplayActive ? "" : undefined}
      data-paused-temp={autoplayActive && pausedTemporarily ? "" : undefined}
      aria-roledescription="carousel"
      aria-label={model.heading || "Lookbook"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
      }}
      onFocusCapture={() => setFocusedWithin(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusedWithin(false);
      }}
    >
      <div className="bsb-rw-shell">
        <div className="bsb-rw-stage-wrap">
          <div className="bsb-rw-header-bar">
            <div className="bsb-rw-header-slot">
              <div className="bsb-rw-header-stage" aria-hidden={open || undefined}>
                {model.heading ? <h2 className="bsb-rw-heading">{model.heading}</h2> : null}
                {model.subtitle ? <p className="bsb-rw-sub">{model.subtitle}</p> : null}
              </div>
              <div className="bsb-rw-header-focus" aria-hidden={!open || undefined}>
                <p className="bsb-rw-look-eyebrow">LOOK {pad2(active)}</p>
                <p className="bsb-rw-look-title">{currentLook?.title || `Look ${active + 1}`}</p>
              </div>
            </div>
            <div className="bsb-rw-header-actions">
              {model.collectionLinkLabel && model.collectionLinkHref ? (
                <a
                  className="bsb-rw-collection-link"
                  href={model.collectionLinkHref}
                  tabIndex={open ? -1 : 0}
                  aria-hidden={open || undefined}
                >
                  <span>{model.collectionLinkLabel}</span>
                  <ArrowRight />
                </a>
              ) : null}
              <button
                ref={closeBtnRef}
                type="button"
                className="bsb-rw-close"
                data-show={open ? "" : undefined}
                aria-label="Close look details"
                tabIndex={open ? 0 : -1}
                onClick={closeLook}
              >
                <CloseIcon />
              </button>
            </div>
          </div>

          <div
            ref={stageRef}
            className="bsb-rw-stage"
            data-dragging={dragging ? "" : undefined}
            tabIndex={0}
            aria-label="Runway looks"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === "ArrowRight") {
                e.preventDefault();
                stepBy(1);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                stepBy(-1);
              } else if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openLook(active);
              }
            }}
          >
            {model.looks.map((look, i) => {
              const isCurrent = i === active;
              return (
                <div
                  key={look.id}
                  ref={(el) => {
                    lookEls.current[i] = el;
                  }}
                  className="bsb-rw-look"
                  role="group"
                  aria-roledescription="slide"
                  aria-label={`${i + 1} of ${count}${look.title ? `: ${look.title}` : ""}`}
                  aria-hidden={open && !isCurrent ? true : undefined}
                >
                  <button
                    type="button"
                    className="bsb-rw-look-btn"
                    tabIndex={open && !isCurrent ? -1 : 0}
                    aria-label={isCurrent ? `Open ${look.title || `look ${i + 1}`}` : `View ${look.title || `look ${i + 1}`}`}
                    onClick={(e) => {
                      if (dragging) return;
                      if (isCurrent) {
                        if (!open) openLook(i, undefined, e.currentTarget);
                      } else {
                        goTo(i);
                      }
                    }}
                  >
                    <div className="bsb-rw-look-img-wrap">
                      <img src={look.image} alt={look.title || `Look ${i + 1}`} loading={i < 3 ? "eager" : "lazy"} draggable={false} />
                    </div>
                    {model.floorShadow ? <span className="bsb-rw-floor" aria-hidden="true" /> : null}
                  </button>
                </div>
              );
            })}
            {model.showPins && currentLook ? (
              <div ref={pinLayerRef} className="bsb-rw-pin-layer" aria-hidden={(!open && !isQueue) || undefined}>
                {currentLook.products.map((p, pi) => {
                  if (p.x === undefined || p.y === undefined) return null;
                  const isPinActive = activePin === p.slug;
                  const showPin = open || isQueue;
                  return (
                    <button
                      key={`${currentLook.id}-${p.slug}`}
                      type="button"
                      className={isQueue ? "bsb-rw-pin bsb-rw-pin-pill" : "bsb-rw-pin"}
                      data-show={showPin ? "" : undefined}
                      data-active={isPinActive ? "" : undefined}
                      style={{ left: `${p.x}%`, top: `${p.y}%`, "--pi": pi } as CSSProperties}
                      aria-label={`${pi + 1}: ${p.title}`}
                      tabIndex={showPin ? 0 : -1}
                      onMouseEnter={() => setActivePin(p.slug)}
                      onMouseLeave={() => setActivePin(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!open) {
                          openLook(active, p.slug);
                        } else {
                          setActivePin(p.slug);
                          setExpandedSlug(p.slug);
                        }
                      }}
                    >
                      <span className="bsb-rw-pin-dot">{pi + 1}</span>
                      {isQueue ? <span className="bsb-rw-pin-text">{p.title}</span> : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {model.pinHint && model.showPins ? (
            <p className="bsb-rw-pin-hint" aria-hidden={!open || undefined}>
              {model.pinHint}
            </p>
          ) : null}

          <div className="bsb-rw-controls">
            {count > 1 ? (
              <button type="button" className="bsb-rw-arrow" aria-label="Previous look" onClick={() => stepBy(-1)}>
                <ArrowLeft />
              </button>
            ) : (
              <span />
            )}

            {count > 1 ? (
              <nav className="bsb-rw-scrubber" aria-label="Choose a look">
                {model.looks.map((look, i) => {
                  const isActive = i === active;
                  return (
                    <button
                      key={look.id}
                      type="button"
                      className="bsb-rw-seg"
                      data-active={isActive ? "" : undefined}
                      aria-current={isActive ? "true" : undefined}
                      aria-label={`Look ${i + 1}${look.title ? `: ${look.title}` : ""}`}
                      onClick={() => goTo(i)}
                    >
                      <span className="bsb-rw-seg-rail">
                        <span key={isActive ? `fill-${active}-${autoplayActive}` : "idle"} className="bsb-rw-seg-fill" />
                      </span>
                      <span className="bsb-rw-seg-label">
                        <span className="bsb-rw-num">{pad2(i)}</span>
                        {isActive && look.title ? <span className="bsb-rw-seg-title">{look.title}</span> : null}
                      </span>
                    </button>
                  );
                })}
              </nav>
            ) : null}

            <div className="bsb-rw-right-ctrl">
              {model.autoplay && count > 1 && !reducedMotion ? (
                <button
                  type="button"
                  className="bsb-rw-play"
                  aria-label={userPaused ? "Play slideshow" : "Pause slideshow"}
                  onClick={() => setUserPaused((p) => !p)}
                >
                  {userPaused ? <PlayIcon /> : <PauseIcon />}
                </button>
              ) : null}
              {count > 1 ? (
                <button type="button" className="bsb-rw-arrow" aria-label="Next look" onClick={() => stepBy(1)}>
                  <ArrowRight />
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {count > 1 ? (
          <>
            <button type="button" className="bsb-rw-arrow bsb-rw-focus-nav" data-dir="prev" aria-label="Previous look" tabIndex={open ? 0 : -1} onClick={() => stepBy(-1)}>
              <ArrowLeft />
            </button>
            <button type="button" className="bsb-rw-arrow bsb-rw-focus-nav" data-dir="next" aria-label="Next look" tabIndex={open ? 0 : -1} onClick={() => stepBy(1)}>
              <ArrowRight />
            </button>
          </>
        ) : null}

        <div className="bsb-rw-backdrop" data-open={open ? "" : undefined} onClick={closeLook} aria-hidden="true" />

        <aside className="bsb-rw-panel" aria-label={model.panelTitle || "In this look"} aria-hidden={!open || undefined} inert={!open ? true : undefined}>
          <span className="bsb-rw-panel-handle" aria-hidden="true" />
          <div className="bsb-rw-panel-head">
            <h3 className="bsb-rw-panel-title">{model.panelTitle}</h3>
            <div>
              <span className="bsb-rw-panel-count">
                {currentLook?.products.length ?? 0} {(currentLook?.products.length ?? 0) === 1 ? "PIECE" : "PIECES"}
              </span>
              <button type="button" className="bsb-rw-panel-close-m" aria-label="Close look details" onClick={closeLook}>
                <CloseIcon />
              </button>
            </div>
          </div>

          <ul key={currentLook?.id} className="bsb-rw-panel-list">
            {(currentLook?.products ?? []).map((p, pi) => (
              <LookCard
                key={p.slug}
                product={p}
                index={pi}
                active={activePin === p.slug}
                panelOpen={open}
                expanded={expandedSlug === p.slug}
                showPrices={model.showPrices}
                onToggleExpand={(slug) => setExpandedSlug((cur) => (cur === slug ? null : slug))}
                onHover={(slug) => setActivePin(slug)}
                onChoice={reportChoice}
                onDone={closeLook}
              />
            ))}
            {(currentLook?.products.length ?? 0) === 0 ? <li className="bsb-rw-card bsb-rw-sub">No products are linked to this look yet.</li> : null}
          </ul>

          {currentLook && currentLook.products.length > 0 && hasPricedItems ? (
            <div className="bsb-rw-panel-foot">
              <div className="bsb-rw-total-row">
                <div>
                  <p className="bsb-rw-total-label">Complete the look</p>
                  <p className="bsb-rw-total-sub">{readySummary}</p>
                </div>
                {model.showPrices && buyableProducts.length > 0 ? <span className="bsb-rw-total-val">{money(lookTotal)}</span> : null}
              </div>
              <button type="button" className="bsb-rw-cta" disabled={addAllBusy || buyableProducts.length === 0} onClick={() => void addFullLook()}>
                <span>{addAllBusy ? "Adding…" : model.ctaLabel}</span>
                <ArrowRight />
              </button>
              {addAllMsg ? (
                <p className="bsb-lb-note" role="status">
                  {addAllMsg}
                </p>
              ) : null}
            </div>
          ) : null}
        </aside>
      </div>

      <p className="bsb-rw-sr" role="status" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}
