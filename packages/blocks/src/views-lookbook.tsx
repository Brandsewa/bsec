/** @jsxRuntime automatic */
/** @jsxImportSource react */
import type { ReactNode } from "react";
import type { BlockRenderArgs, RailSliderModel, RenderContext, RunwayLookbookModel } from "./types.ts";
import type * as R from "./registry.ts";

/**
 * Lookbook app (ADR-079). These draw a plain, scriptless version: pictures and links to the products. The storefront
 * swaps in its interactive components through `renderRunwayLookbook` / `renderRailSlider`; the editor shows this version.
 * With no data (app off, lookbook missing or empty) the storefront draws nothing and the editor a short note.
 */
type A<P> = BlockRenderArgs<P>;
const src = (ctx: RenderContext | undefined, id: string | undefined): string | undefined => (id ? (ctx?.mediaUrl?.(id) ?? undefined) : undefined);

export function RunwayLookbookView({ props, ctx }: A<R.RunwayLookbookProps>): ReactNode {
  const d = ctx?.blockId ? ctx.data?.[ctx.blockId] : undefined;
  const looks = (d?.kind === "lookbook" ? d.looks : []).flatMap((l) => {
    const image = src(ctx, l.imageMediaId);
    if (!image) return [];
    return [
      {
        id: l.id,
        title: l.title,
        image,
        products: l.products.map(({ product, x, y }) => ({
          slug: product.slug,
          title: product.title,
          brand: product.brandName,
          price: product.priceMin,
          priceOnRequest: !!product.priceOnRequest,
          image: src(ctx, product.imageMediaId) ?? product.imageUrl,
          x,
          y,
        })),
      },
    ];
  });
  if (!looks.length) {
    return ctx?.editing ? (
      <section className={`bsb bs-block-runway-lookbook bsb-rw bsb-rw-bg-${props.background} bsb-rw-h-${props.heightMode}`} aria-label={props.heading || "Runway lookbook"}>
        <div className="bsb-rw-empty">
          {props.heading ? <h2 className="bsb-rw-heading">{props.heading}</h2> : null}
          {props.subtitle ? <p className="bsb-rw-sub">{props.subtitle}</p> : null}
          <p className="bsb-rw-empty-note">Lookbook: pick a lookbook with at least one look (Apps &gt; Lookbook).</p>
        </div>
      </section>
    ) : null;
  }

  const model: RunwayLookbookModel = {
    heading: props.heading,
    subtitle: props.subtitle,
    collectionLinkLabel: props.collectionLinkLabel,
    collectionLinkHref: props.collectionLinkHref,
    panelTitle: props.panelTitle,
    ctaLabel: props.ctaLabel,
    pinHint: props.pinHint,
    displayStyle: props.displayStyle,
    background: props.background,
    imageBlend: props.imageBlend,
    showPins: props.showPins,
    autoplay: props.autoplay,
    interval: props.interval,
    depthBlur: props.depthBlur,
    floorShadow: props.floorShadow,
    heightMode: props.heightMode,
    showPrices: props.showPrices,
    looks,
  };

  // Scriptless fallback & editor preview: renders the studio stage aesthetic with flanking previews and direct product links.
  const classes = [
    "bsb bs-block-runway-lookbook bsb-rw",
    `bsb-rw-style-${props.displayStyle}`,
    `bsb-rw-bg-${props.background}`,
    `bsb-rw-h-${props.heightMode}`,
    props.imageBlend === "multiply" && props.background !== "dark" ? "bsb-rw-blend" : "",
    props.depthBlur ? "bsb-rw-depth" : "",
    props.floorShadow ? "bsb-rw-shadow" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const centerIdx = props.displayStyle === "queue" ? 0 : looks.length > 2 ? 1 : 0;
  const fallback = (
    <section className={classes} aria-roledescription="carousel" aria-label={props.heading || "Lookbook"}>
      <div className="bsb-rw-shell">
        <div className="bsb-rw-stage-wrap">
          <div className="bsb-rw-header">
            <div className="bsb-rw-header-slot">
              {props.heading ? <h2 className="bsb-rw-heading">{props.heading}</h2> : null}
              {props.subtitle ? <p className="bsb-rw-sub">{props.subtitle}</p> : null}
            </div>
            {props.collectionLinkLabel && props.collectionLinkHref ? (
              <a className="bsb-rw-collection-link" href={props.collectionLinkHref}>
                <span>{props.collectionLinkLabel}</span>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12h14m-6-6 6 6-6 6" />
                </svg>
              </a>
            ) : null}
          </div>
          <div className="bsb-rw-static-track">
            {looks.slice(0, 5).map((l, i) => (
              <figure key={l.id} className="bsb-rw-static-item" data-center={i === centerIdx ? "" : undefined}>
                <div className="bsb-rw-figure-box">
                  <img src={l.image} alt={l.title || `Look ${i + 1}`} loading={i === centerIdx ? "eager" : "lazy"} />
                  {props.floorShadow ? <span className="bsb-rw-floor" aria-hidden="true" /> : null}
                </div>
                <figcaption className="bsb-rw-static-cap">
                  <span className="bsb-rw-num">{String(i + 1).padStart(2, "0")}</span>
                  <span>{l.title || `Look ${i + 1}`}</span>
                  {!ctx?.editing && l.products.length > 0 ? (
                    <ul className="bsb-rw-static-links">
                      {l.products.map((p) => (
                        <li key={p.slug}>
                          <a href={`/products/${p.slug}`}>{p.title}</a>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </figcaption>
              </figure>
            ))}
          </div>
          {looks[centerIdx] ? (
            <div className="bsb-rw-controls" aria-hidden="true">
              <div className="bsb-rw-scrubber">
                {looks.map((l, i) => (
                  <span key={l.id} className="bsb-rw-seg" data-active={i === centerIdx ? "" : undefined}>
                    <span className="bsb-rw-seg-rail">
                      <span className="bsb-rw-seg-fill" />
                    </span>
                    <span className="bsb-rw-seg-label">
                      <span className="bsb-rw-num">{String(i + 1).padStart(2, "0")}</span>
                      {i === centerIdx && l.title ? <span className="bsb-rw-seg-title">{l.title}</span> : null}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );

  return ctx?.renderRunwayLookbook ? ctx.renderRunwayLookbook({ model, fallback }) : fallback;
}

export function RailSliderView({ props, ctx }: A<R.RailSliderProps>): ReactNode {
  const d = ctx?.blockId ? ctx.data?.[ctx.blockId] : undefined;
  const items = (d?.kind === "rail" ? d.items : []).flatMap((item) => {
    const front = src(ctx, item.frontMediaId);
    if (!front) return [];
    return [
      {
        id: item.id,
        slug: item.product.slug,
        title: item.product.title,
        brand: item.product.brandName,
        price: item.product.priceMin,
        priceOnRequest: !!item.product.priceOnRequest,
        front,
        side: src(ctx, item.sideMediaId),
        back: src(ctx, item.backMediaId),
      },
    ];
  });
  if (!items.length) {
    return ctx?.editing ? (
      <section className={`bsb bs-block-rail-slider bsb-rs bsb-rs-bg-${props.background}`} aria-label={`${props.heading} ${props.headingAccent}`.trim() || "Rail slider"}>
        <div className="bsb-rs-empty">
          {props.eyebrow ? <p className="bsb-rs-eyebrow">{props.eyebrow}</p> : null}
          <h2 className="bsb-rs-heading">
            {props.heading} {props.headingAccent ? <span className="bsb-rs-accent">{props.headingAccent}</span> : null}
          </h2>
          <p className="bsb-rs-empty-note">Rail slider: pick a Slider (front &amp; back) under Apps &gt; Lookbook.</p>
        </div>
      </section>
    ) : null;
  }

  const model: RailSliderModel = {
    eyebrow: props.eyebrow,
    heading: props.heading,
    headingAccent: props.headingAccent,
    caption: props.caption,
    ctaLabel: props.ctaLabel,
    ctaHref: props.ctaHref,
    hintText: props.hintText,
    background: props.background,
    imageBlend: props.imageBlend,
    showPrices: props.showPrices,
    railStyle: props.railStyle,
    curveDepth: props.curveDepth,
    items,
  };

  const sag = props.railStyle === "straight" || props.curveDepth === "flat" ? 0 : props.curveDepth === "deep" ? 96 : 54;
  const svgH = 100 + sag;
  const classes = [
    "bsb bs-block-rail-slider bsb-rs",
    `bsb-rs-bg-${props.background}`,
    props.imageBlend === "multiply" && props.background !== "dark" ? "bsb-rs-blend" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const fallback = (
    <section className={classes} aria-label={`${props.heading} ${props.headingAccent}`.trim() || "Rail slider"}>
      <div className="bsb-rs-head">
        {props.eyebrow ? <p className="bsb-rs-eyebrow">{props.eyebrow}</p> : null}
        <h2 className="bsb-rs-heading">
          {props.heading} {props.headingAccent ? <span className="bsb-rs-accent">{props.headingAccent}</span> : null}
        </h2>
      </div>
      <div className="bsb-rs-static-wrap">
        <svg className="bsb-rs-wire" viewBox={`0 0 1440 ${svgH}`} preserveAspectRatio="none" style={{ height: `${svgH}px` }} aria-hidden="true">
          <path d={`M 0 26 Q 720 ${26 + sag * 2} 1440 26`} fill="none" stroke="currentColor" strokeWidth="5" opacity="0.28" vectorEffect="non-scaling-stroke" />
        </svg>
        <ul className="bsb-rs-static-track">
          {items.map((item) => (
            <li key={item.id} className="bsb-rs-static-item">
              <a href={`/products/${item.slug}`} className="bsb-rs-static-link">
                <img src={item.side ?? item.front} alt={item.title} loading="lazy" />
                <span>{item.title}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
      {(props.hintText || props.caption || props.ctaLabel) ? (
        <div className="bsb-rs-foot">
          <p className="bsb-rs-hint">{props.hintText}</p>
          <div className="bsb-rs-foot-right">
            {props.caption ? <p className="bsb-rs-caption">{props.caption}</p> : null}
            {props.ctaLabel && props.ctaHref ? (
              <a className="bsb-rs-cta" href={props.ctaHref}>
                {props.ctaLabel} →
              </a>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );

  return ctx?.renderRailSlider ? ctx.renderRailSlider({ model, fallback }) : fallback;
}
