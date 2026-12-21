import { Suspense } from "react";
import { HomeFooter } from "@/components/marketing/home/HomeFooter.tsx";
import { HomeNav } from "@/components/marketing/home/HomeNav.tsx";
import { HomeRoot } from "@/components/marketing/home/HomeRoot.tsx";
import { GetStartedFlow } from "./get-started-flow.tsx";

/**
 * Signup, inside the website's own header and footer so it reads as one site. Unlike PageFrame pages it is not hidden by the
 * "coming soon" or maintenance hold: the middleware already limits it to the platform host.
 */
export default function GetStartedPage() {
  return (
    <HomeRoot>
      <HomeNav />
      <main id="main" className="gs-main">
        <h1 className="sr-only">Create your store</h1>
        <Suspense fallback={<div className="bm-dim p-12 text-center">Loading...</div>}>
          <GetStartedFlow />
        </Suspense>
      </main>
      <HomeFooter />
      <style>{CSS}</style>
    </HomeRoot>
  );
}

const CSS = `
.gs-main{min-height:calc(100svh - 4rem);display:grid;place-items:center;padding:3rem 1rem}
.gs-card{width:100%;max-width:32rem;border:1px solid color-mix(in srgb,currentColor 14%,transparent);border-radius:1.25rem;padding:clamp(1.25rem,5vw,2rem);background:color-mix(in srgb,currentColor 3%,transparent)}
.mk ol.gs-steps{display:flex;gap:.5rem;padding:0;margin:1.75rem 0 0;font-size:.75rem}
.gs-steps li{flex:1;padding-top:.5rem;border-top:3px solid color-mix(in srgb,currentColor 15%,transparent);opacity:.6}
.gs-steps li.on{border-color:currentColor;opacity:1;font-weight:600}
.mk.mk.mk h2.gs-h{font-size:1.5rem;font-weight:650;letter-spacing:-.02em;margin:0 0 .5rem;line-height:1.2}
.gs-form{display:grid;gap:1.25rem}
.gs-form>div>.bm-label,.gs-form>fieldset>legend{margin-bottom:.6rem;display:block}
.gs-form .bm-dim.text-xs{margin-top:.5rem}
.gs-google{display:flex;justify-content:center;min-height:2.75rem;color-scheme:light}
.gs-google:empty{display:none}
.gs-card [role=alert]{margin-bottom:1.5rem}
.gs-link{background:none;border:0;padding:0;color:inherit;text-decoration:underline;cursor:pointer;font:inherit}
.gs-notice{margin:0 0 1.5rem;padding:.7rem .9rem;border-radius:.7rem;font-size:.9rem;background:color-mix(in srgb,var(--ok,#2a9d6b) 14%,transparent)}
.gs-pw{position:relative}
.gs-pw .bm-input{padding-right:4rem}
.gs-show{position:absolute;inset-block:0;right:0;width:4rem;background:none;border:0;color:inherit;opacity:.7;cursor:pointer;font-size:.8rem}
.gs-stores{list-style:none;margin:0;padding:0;display:grid;gap:.5rem}
.gs-store{display:flex;align-items:center;gap:.8rem;width:100%;padding:.8rem;border-radius:.9rem;border:1px solid color-mix(in srgb,currentColor 14%,transparent);background:none;color:inherit;text-decoration:none;text-align:left;cursor:pointer;font:inherit}
.gs-store:hover,.gs-store:focus-visible{border-color:currentColor}
.gs-store span:nth-child(2){flex:1;display:grid}
.gs-store small{opacity:.65}
.gs-initial,.gs-plus{display:grid;place-items:center;width:2.4rem;height:2.4rem;border-radius:.7rem;background:color-mix(in srgb,currentColor 10%,transparent);font-weight:700;font-size:.85rem}
.gs-plus{border:1.5px dashed currentColor;background:none;font-size:1.3rem;font-weight:500}
.gs-badge{font-size:.72rem;padding:.2rem .55rem;border-radius:999px;background:color-mix(in srgb,currentColor 10%,transparent)}
.gs-active{background:color-mix(in srgb,var(--ok,#2a9d6b) 20%,transparent)}
.gs-inactive{background:color-mix(in srgb,var(--bad,#c0392b) 18%,transparent)}
.gs-slug{display:flex;align-items:center;gap:.25rem;padding:0}
.gs-slug-input{flex:1;min-width:0;background:transparent;border:0;outline:0;color:inherit;font:inherit;padding:.75rem 0 .75rem .9rem}
.gs-slug-suffix{padding-right:.9rem;white-space:nowrap}
.gs-slug:focus-within{outline:2px solid color-mix(in srgb,currentColor 40%,transparent);outline-offset:1px}
.gs-promo summary{cursor:pointer;font-size:.9rem;opacity:.8}
.gs-choices{border:0;padding:0;margin:0;display:grid;gap:.75rem}
.gs-choice{display:flex;align-items:center;gap:.9rem;padding:1rem;border-radius:.9rem;border:1px solid color-mix(in srgb,currentColor 14%,transparent);cursor:pointer}
.gs-choice.on{border-color:currentColor;background:color-mix(in srgb,currentColor 6%,transparent)}
.gs-choice input{width:1.1rem;height:1.1rem;accent-color:currentColor}
.gs-choice span{display:grid}
.gs-choice small{opacity:.65}
.gs-plan{align-items:flex-start}
.gs-plan input{margin-top:.2rem}
.gs-plan>span:nth-of-type(1){flex:1}
.gs-plan-price{margin-left:auto;font-weight:600;white-space:nowrap;text-align:right}
.gs-plan-bullets{margin:.5rem 0 0;padding-left:1.1rem;font-size:.8rem;opacity:.8;list-style:disc}
.gs-badge-inline{margin-left:.5rem;font-size:.7rem;font-style:normal;font-weight:600;padding:.1rem .45rem;border-radius:999px;background:color-mix(in srgb,currentColor 12%,transparent)}
.gs-trial{display:grid;gap:.25rem;padding:1rem;border-radius:.9rem;background:color-mix(in srgb,currentColor 7%,transparent);font-size:.9rem}
.gs-promo-row{display:flex;gap:.5rem;align-items:stretch}
.gs-promo-row .bm-input{flex:1}
.gs-spin{width:2rem;height:2rem;margin:0 auto;border-radius:50%;border:3px solid color-mix(in srgb,currentColor 20%,transparent);border-top-color:currentColor;animation:gs-r .8s linear infinite}
@keyframes gs-r{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.gs-spin{animation:none}}
`;
