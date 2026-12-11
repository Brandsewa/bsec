/**
 * One preview tab per page: previewing the same page again reloads the tab that is already open instead of stacking up
 * new ones. The handles live for as long as the admin app is loaded, so leaving and reopening a page keeps its tab.
 */
const tabs = new Map<string, Window>();

export interface PreviewTab {
  /** The tab was already open before this click. */
  reused: boolean;
  /** False when the browser would not open a tab at all (pop-up blocked). */
  available: boolean;
  show: (url: string) => void;
  /** Gives up: closes a tab opened for this click, and leaves an earlier preview as it was. */
  cancel: () => void;
}

/** Call straight from the click, before any await: browsers only allow a new tab while the click is being handled. */
export function claimPreviewTab(key: string, open: () => Window | null = () => window.open("", "_blank")): PreviewTab {
  const existing = tabs.get(key);
  const current = existing && !existing.closed ? existing : null;
  const reused = current !== null;
  const win = current ?? open();
  if (win && !reused) {
    // The store page must never be able to steer the admin tab.
    win.opener = null;
    tabs.set(key, win);
  }
  if (win && reused) win.focus();
  return {
    reused,
    available: Boolean(win),
    show: (url) => {
      if (!win) return;
      win.location.replace(url);
      win.focus();
    },
    cancel: () => {
      if (win && !reused) {
        win.close();
        tabs.delete(key);
      }
    },
  };
}
