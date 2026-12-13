/**
 * One preview tab per page: previewing the same page again updates the tab that is already open instead of stacking up
 * new ones. The tab is cut off from the admin (`opener = null`) so a store page can never steer the admin tab, and
 * browsers then refuse to let the admin navigate or close it. So the admin asks: it posts the new address to the tab,
 * and the storefront (apps/web `PreviewListener`) loads it itself and answers. No answer (the tab has wandered off to
 * another site) means a fresh tab. The handles live as long as the admin app is loaded.
 */
const tabs = new Map<string, Window>();

const LOAD = "bs-preview:load";
const LOADING = "bs-preview:loading";

export type PreviewOutcome = "opened" | "updated" | "blocked";

export interface PreviewTab {
  show: (url: string) => Promise<PreviewOutcome>;
  /** Gives up: closes a tab opened for this click and leaves an earlier preview as it was. */
  cancel: () => void;
}

/** Posts the address to the open tab; true when the storefront there says it is loading it. */
function askToLoad(tab: Window, url: string, wait: number): Promise<boolean> {
  const origin = new URL(url, window.location.href).origin;
  return new Promise((resolve) => {
    const done = (answered: boolean) => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(answered);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source === tab && e.origin === origin && (e.data as { type?: unknown } | null)?.type === LOADING) done(true);
    };
    const timer = setTimeout(() => done(false), wait);
    window.addEventListener("message", onMessage);
    // The origin is named, so the address (which can carry a preview key) reaches the store only.
    tab.postMessage({ type: LOAD, url }, origin);
  });
}

const blankTab = () => window.open("", "_blank");

/** Call straight from the click, before any await: browsers only allow a new tab while the click is being handled. */
export function claimPreviewTab(key: string, options: { open?: () => Window | null; wait?: number } = {}): PreviewTab {
  const open = options.open ?? blankTab;
  const found = tabs.get(key);
  const previous = found && !found.closed ? found : null;
  const prepare = (): Window | null => {
    const win = open();
    if (win) win.opener = null;
    return win;
  };
  let fresh = previous ? null : prepare();
  return {
    show: async (url) => {
      if (previous && (await askToLoad(previous, url, options.wait ?? 1500))) return "updated";
      fresh ??= prepare();
      if (!fresh) return "blocked";
      fresh.location.replace(url);
      tabs.set(key, fresh);
      return "opened";
    },
    cancel: () => fresh?.close(),
  };
}
