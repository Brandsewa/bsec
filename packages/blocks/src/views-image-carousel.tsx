/** @jsxRuntime automatic */
/** @jsxImportSource react */
import type { CSSProperties, ReactNode } from "react";
import type { BlockRenderArgs, GalleryViewerImage } from "./types.ts";
import { mediaImage } from "./media-image.ts";
import { layoutStyle } from "./layout.ts";
import type * as R from "./registry.ts";

/**
 * Image carousel (Modern Web Guidance `carousel`): a native scroll-snap row that works without script. The storefront
 * adds the arrows, page lines and autoplay through the same island as the product slider, and the same full-screen
 * viewer as the gallery, so no new browser code ships for it. Continuous scroll (guide `motion`) is CSS only: a
 * transform animation over two copies of the pictures, with a stop control (WCAG 2.2.2).
 */

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

const pauseIcons = (
  <>
    <svg className="bsb-hs-pause-i" viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
    <svg className="bsb-hs-play-i" viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  </>
);

const arrowSvg = (d: string) => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

export function ImageCarouselView({ props, ctx }: BlockRenderArgs<R.ImageCarouselProps>): ReactNode {
  const shown = (share: number) => Math.ceil(100 / share);
  const sizes = props.imageWidth ? `${props.imageWidth}px` : `(max-width: 767px) ${shown(props.perViewMobile)}vw, (max-width: 1023px) ${shown(props.perViewTablet)}vw, ${shown(props.perViewDesktop)}vw`;
  const viewer: GalleryViewerImage[] = [];
  const viewerIndex = new Map<number, number>();

  const pictures = props.images.flatMap((im) => {
    const detail = ctx?.mediaDetails?.(im.mediaId);
    const url = detail?.url ?? ctx?.mediaUrl?.(im.mediaId);
    return url ? [{ im, detail, url }] : [];
  });
  const marquee = props.autoplay && props.scrollStyle === "continuous";
  // `copy` is the repeat used only to make continuous scroll seamless: hidden from assistive tech and the Tab key.
  const slide = ({ im, detail, url }: (typeof pictures)[number], i: number, copy: boolean, key: string) => {
    const info = mediaImage(
      detail ? { url, width: detail.width, height: detail.height, focalX: detail.focalX, focalY: detail.focalY, dominantColor: detail.dominantColor, derivatives: detail.derivatives } : { url },
      { sizes },
    );
    const alt = im.caption || detail?.alt || "";
    const img = (
      <img
        src={info.src}
        srcSet={info.srcSet}
        sizes={info.srcSet ? info.sizes : undefined}
        alt={alt}
        // A moving row would show blank boxes if its pictures waited to be near the screen.
        loading={marquee ? "eager" : "lazy"}
        fetchPriority={marquee ? "low" : undefined}
        decoding="async"
        {...(detail?.width && detail.height ? { width: detail.width, height: detail.height } : {})}
        style={{ objectPosition: info.objectPosition, backgroundColor: info.dominantColor ?? undefined }}
      />
    );
    const skip = copy ? -1 : undefined;
    let media: ReactNode = <div className="bsb-ic-frame">{img}</div>;
    if (im.link) {
      media = (
        <a className="bsb-ic-frame" href={im.link} tabIndex={skip} aria-label={alt ? undefined : `Picture ${i + 1}`}>
          {img}
        </a>
      );
    } else if (props.lightbox) {
      const n = copy ? viewerIndex.get(i) : viewer.length;
      if (!copy) {
        viewerIndex.set(i, viewer.length);
        viewer.push({ src: url, thumb: info.src, alt, caption: im.caption });
      }
      media = (
        <button type="button" className="bsb-ic-frame bsb-ic-open" data-gal-i={n} tabIndex={skip} aria-label={alt ? `Open ${alt}` : `Open picture ${i + 1}`}>
          {img}
        </button>
      );
    }
    return (
      <figure
        key={key}
        className={cx("bsb-psc-item", copy && "bsb-ic-copy")}
        data-psc-item={marquee ? undefined : ""}
        {...(copy ? { "aria-hidden": true } : { role: "group", "aria-roledescription": "slide", "aria-label": `${i + 1} of ${pictures.length}` })}
      >
        {media}
        {props.showCaptions && im.caption ? <figcaption className="bsb-ic-cap">{im.caption}</figcaption> : null}
      </figure>
    );
  };
  const slides = pictures.map((p, i) => slide(p, i, false, `${p.im.mediaId}-${i}`));

  // Continuous scroll: one half of the row must be at least as wide as the screen, so few pictures are repeated.
  const inView = Math.max(props.perViewDesktop, props.perViewTablet, props.perViewMobile, props.imageWidth ? Math.ceil(1920 / props.imageWidth) : 0);
  const repeats = pictures.length ? Math.ceil(inView / pictures.length) : 1;
  const copies = marquee ? Array.from({ length: repeats * 2 - 1 }, (_, r) => pictures.map((p, i) => slide(p, i, true, `copy-${r}-${i}`))).flat() : [];

  // Nothing to show: no empty section on the store; the editor keeps a hint so the widget can be found.
  const live = Boolean(ctx?.renderProductShowcase);
  if (slides.length === 0 && live) return null;

  const hasHead = Boolean(props.title || props.description);
  const style = {
    "--psc-d": props.perViewDesktop,
    "--psc-t": props.perViewTablet,
    "--psc-m": props.perViewMobile,
    "--psc-gap": `${props.gap}px`,
    "--ic-rad": `${props.radius}px`,
    "--ic-fit": props.fit,
    ...(props.imageHeight ? { "--ic-h": `${props.imageHeight}px` } : null),
    ...(props.imageHeightMobile ? { "--ic-hm": `${props.imageHeightMobile}px` } : null),
    ...(props.imageWidth ? { "--ic-w": `${props.imageWidth}px` } : null),
    ...(marquee ? { "--ic-dur": `${pictures.length * repeats * props.pictureSeconds}s` } : null),
    ...layoutStyle(props.box),
  } as CSSProperties;

  const markup = (
    <section
      className={cx(
        "bsb bs-block-image-carousel bsb-psc bsb-lay bsb-ic",
        `bsb-tone-${props.tone}`,
        `bsb-ic-shape-${props.shape}`,
        props.imageHeight > 0 && "bsb-ic-h",
        props.imageHeightMobile > 0 && "bsb-ic-hm",
        props.imageWidth > 0 && "bsb-ic-w",
        props.arrowsShow === "hover" && "bsb-ic-arrows-hover",
        marquee && props.pauseOnHover && "bsb-ic-hoverstop",
      )}
      style={style}
      data-psc={marquee ? undefined : ""}
      aria-roledescription="carousel"
      aria-label={props.title || "Pictures"}
    >
      <div className={cx("bsb-w", `bsb-w-${props.width}`)}>
        {hasHead ? (
          <div className={cx("bsb-ic-head", `bsb-align-${props.headerAlign}`)}>
            {props.title ? <h2 className="bsb-heading bsb-lvl-h2">{props.title}</h2> : null}
            {props.description ? <p className="bsb-muted">{props.description}</p> : null}
          </div>
        ) : null}
        {slides.length === 0 ? (
          <p className="bsb-muted bsb-align-center">Add pictures to this carousel.</p>
        ) : marquee ? (
          <div className="bsb-psc-viewport">
            <div className="bsb-ic-marquee">
              <div className="bsb-ic-run">
                {slides}
                {copies}
              </div>
            </div>
            <label className="bsb-hs-pause bsb-ic-stop">
              <input type="checkbox" aria-label="Pause moving pictures" />
              {pauseIcons}
            </label>
          </div>
        ) : (
          <div className="bsb-psc-panel" data-psc-panel="">
            <div className="bsb-psc-viewport">
              <div className="bsb-psc-track" data-psc-track="" tabIndex={0}>
                {slides}
              </div>
              {props.arrows ? (
                <div className="bsb-hs-arrows bsb-psc-arrows bsb-hs-arrow-circle bsb-hs-arrow-md bsb-hs-arrow-c-light">
                  <button type="button" className="bsb-hs-arrow bsb-hs-prev" data-psc-prev="" aria-label="Previous pictures">
                    {arrowSvg("M15 5l-7 7 7 7")}
                  </button>
                  <button type="button" className="bsb-hs-arrow bsb-hs-next" data-psc-next="" aria-label="Next pictures">
                    {arrowSvg("M9 5l7 7-7 7")}
                  </button>
                </div>
              ) : null}
              {props.autoplay ? (
                // Moving content needs a way to stop it (WCAG 2.2.2). Shown by the script only when autoplay will run.
                <button type="button" className="bsb-hs-pause" data-psc-pause="" aria-label="Pause slideshow" hidden>
                  {pauseIcons}
                </button>
              ) : null}
            </div>
            {props.dots ? <div className={cx("bsb-hs-dots bsb-psc-dots bsb-hs-dots-center bsb-hs-dots-md", props.arrows && !props.dotsDesktop && "bsb-hs-dots-mobile", `bsb-hs-dots-c-${props.dotsColor}`)} data-psc-dots="" role="group" aria-label="Choose page" /> : null}
          </div>
        )}
      </div>
    </section>
  );

  const withViewer = viewer.length > 0 && ctx?.renderGallery ? <>{ctx.renderGallery({ images: viewer, children: markup })}</> : markup;
  const behavior = { tabs: false, autoplay: props.autoplay, interval: props.interval, loop: props.loop, pauseOnHover: props.pauseOnHover };
  return slides.length > 0 && !marquee && ctx?.renderProductShowcase ? <>{ctx.renderProductShowcase({ options: behavior, children: withViewer })}</> : withViewer;
}
