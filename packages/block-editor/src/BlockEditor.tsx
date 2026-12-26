import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Puck, blocksPlugin, outlinePlugin, useGetPuck, type Plugin } from "@puckeditor/core";
import "@puckeditor/core/puck.css";
import "@bs/blocks/blocks.css";
import "@bs/blocks/marketing.css";
import { documentToPuck, puckToDocument, type BlockInstance, type PuckData, type PuckItem } from "@bs/blocks";
import { buildPuckConfig, type EditorPageKind } from "./config.tsx";
import { useFontLink } from "./fonts.ts";
import { FrameContext, FrameEditContext, HostContext, RenderDataContext, ThemeColorsContext, type BlockEditorHost, type EditorRenderData } from "./context.tsx";
import { dataSignature } from "./signature.ts";
import { claimPreviewTab } from "./preview-tab.ts";
import { ThemeSettingsPanel, type ThemeTokens } from "./ThemeSettings.tsx";
import { extractGlobalColors } from "./ColorPickerSwatch.tsx";
import { EDITOR_VIEWPORTS } from "./viewports.ts";
import { EditorHeader, EditorHeaderContext, type EditorHeaderState } from "./EditorHeader.tsx";
import { FooterPanel, HeaderPanel } from "./HeaderFooterPanels.tsx";
import { GeneralPanel, WebsiteThemePanel } from "./GeneralPanel.tsx";
import { ROOT_ZONE, wrapDroppedWidget } from "./wrap-on-drop.ts";
import { OutlineWithActions, SectionActionsProvider } from "./OutlineActions.tsx";
import { HistoryPanelContext, HistoryPanelFromContext, type HistoryHost, type HistoryPanelState } from "./HistoryPanel.tsx";

export interface BlockEditorProps {
  title: string;
  initialBlocks: BlockInstance[];
  host: BlockEditorHost;
  /** --bs-* CSS variables of the store's theme, so the canvas matches the storefront. */
  themeVars?: Record<string, string> | undefined;
  onSaveDraft: (blocks: BlockInstance[]) => Promise<void>;
  onPublish: (blocks: BlockInstance[]) => Promise<void>;
  onExit: () => void;
  /** Storefront URL that shows the saved draft (opened after saving). */
  previewHref?: string | undefined;
  /**
   * Preview in another browser tab through a link the host creates (for example a temporary share link). The
   * editor saves the draft first, opens the tab straight away (so pop-up blockers allow it), then sends the tab to
   * the returned URL. Takes precedence over previewHref.
   */
  onPreview?: (() => Promise<string | undefined>) | undefined;
  publishLabel?: string | undefined;
  /** Limits the block picker to what suits this page (header, footer, product, ...). */
  pageKind?: EditorPageKind | undefined;
  /** Google Fonts stylesheet for the theme's fonts, so the canvas shows the real typefaces. */
  fontsHref?: string | null | undefined;
  /** Called with the latest blocks on every edit, so a host with several pages can keep them all. */
  onBlocksChange?: ((blocks: BlockInstance[]) => void) | undefined;
  /** The host has unsaved work outside this canvas (other pages); keeps Save draft enabled. */
  externalDirty?: boolean | undefined;
  /** Shown in the header and footer blocks on the canvas. */
  storeName?: string | undefined;
  /** CSS height of the editor (default the full viewport). */
  height?: string | undefined;
  /**
   * Global theme settings. When given, the sidebar gets a "Theme settings" tab (colours, fonts, corners, buttons)
   * that edits the theme's tokens from any page; the host owns the tokens and recomputes themeVars/fontsHref.
   */
  themeTokens?: ThemeTokens | undefined;
  onThemeTokensChange?: ((tokens: ThemeTokens) => void) | undefined;
  /** Read-only theme tab (the user may not change the theme), with an optional line explaining when changes apply. */
  themeSettingsDisabled?: boolean | undefined;
  themeSettingsNote?: string | undefined;
  /** Label of the back/exit button in the toolbar (default "Exit"). */
  exitLabel?: string | undefined;
  /**
   * The theme's header and footer, drawn read-only around the page being edited (the one being edited, when it is the
   * header or the footer, is left out). Their menus resolve through the same render data as the page.
   */
  frame?: { header: BlockInstance[]; footer: BlockInstance[] } | undefined;
  /**
   * Called with the new header or footer blocks when the Header or Footer tab changes a setting. Giving it turns
   * those tabs on; the host keeps the blocks (the editor stays controlled through `frame`) and saves them.
   */
  onFrameChange?: ((part: "header" | "footer", blocks: BlockInstance[]) => void) | undefined;
  /** A page switcher in the toolbar for hosts that edit several pages in one workspace. */
  pages?: { value: string; options: Array<{ value: string; label: string }>; onChange: (value: string) => void } | undefined;
  /** Gives the rail a History tab: saved versions of this page, a canvas preview of any of them, and restore (docs/PAGE-VERSION-HISTORY-PLAN.md). */
  history?: HistoryHost | undefined;
}

/**
 * Preview widths, listed largest first (Desktop, Tablet, Mobile) with matching icons. They sit on the
 * common device breakpoints and on the correct side of the stylesheet's own (blocks.css and the theme's
 * heading sizes: tablet from 768px, desktop from 1024px), so each preview applies the rules a real
 * device of that class would: 1280px laptop/desktop, 768px portrait tablet, 375px phone.
 */
const VIEWPORTS = EDITOR_VIEWPORTS.map(({ width, height, label, icon }) => ({ width, height, label, icon }));
const DEFAULT_VIEWPORT = { width: EDITOR_VIEWPORTS[0].width, height: EDITOR_VIEWPORTS[0].height };

interface ThemePanelState {
  tokens: ThemeTokens;
  onChange: (tokens: ThemeTokens) => void;
  disabled?: boolean | undefined;
  note?: string | undefined;
}
const ThemePanelContext = createContext<ThemePanelState | null>(null);

/**
 * The plugin's render function must keep the same identity between edits: Puck treats a new function as a new
 * component and remounts it, which reset the panel (its open section) on every change. The live values travel
 * through context instead.
 */
function ThemePanelFromContext() {
  const state = useContext(ThemePanelContext);
  return state ? <ThemeSettingsPanel tokens={state.tokens} onChange={state.onChange} disabled={state.disabled} note={state.note} /> : <></>;
}

const railIcon = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

function GeneralIcon() {
  return (
    <svg {...railIcon}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function HistoryIcon() {
  return (
    <svg {...railIcon}>
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v5h5" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function HeaderIcon() {
  return (
    <svg {...railIcon}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18" />
      <path d="M7 6.5h.01M10 6.5h.01" />
    </svg>
  );
}

function FooterIcon() {
  return (
    <svg {...railIcon}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 15h18" />
      <path d="M7 17.5h.01M10 17.5h.01" />
    </svg>
  );
}

function ThemeIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="13.5" cy="6.5" r="1.5" />
      <circle cx="17.5" cy="10.5" r="1.5" />
      <circle cx="8.5" cy="7.5" r="1.5" />
      <circle cx="6.5" cy="12.5" r="1.5" />
      <path d="M12 22a10 10 0 1 1 10-10c0 2.5-2 3.5-4 3.5h-2a2 2 0 0 0-1.5 3.3A2 2 0 0 1 12 22z" />
    </svg>
  );
}


/** The block that makes a template page what it is. */
const MAIN_BLOCKS: Partial<Record<EditorPageKind, readonly string[]>> = {
  blogArchive: ["BlogListing"],
  marketingBlogArchive: ["BlogListing"],
  collection: ["CollectionProducts", "CollectionListing"],
};

/** Lives inside Puck so the editor can reach Puck's own state and dispatch (used to wrap a newly dropped widget). */
type PuckGetter = ReturnType<typeof useGetPuck>;
function PuckBridge({ onReady }: { onReady: (get: PuckGetter) => void }) {
  const get = useGetPuck();
  useEffect(() => onReady(get), [get, onReady]);
  return null;
}

/** The long-running step the toolbar is showing. */
type Working = "save" | "publish" | "preview";

/**
 * The editor builds its block picker once, when it mounts, so it waits to hear which apps add blocks. A host without any
 * app (the Super Admin editors) mounts at once.
 */
export function BlockEditor(props: BlockEditorProps) {
  const { host } = props;
  const [apps, setApps] = useState<ReadonlySet<string> | null>(() => (host.listLookbooks ? null : new Set()));
  useEffect(() => {
    let mounted = true;
    host.listLookbooks?.()
      .then((list) => mounted && setApps(new Set(list ? ["lookbook"] : [])))
      .catch(() => mounted && setApps(new Set()));
    return () => {
      mounted = false;
    };
  }, [host]);
  return apps ? <Editor {...props} apps={apps} /> : <p role="status" style={{ padding: 24 }}>Loading the editor…</p>;
}

function Editor({ apps, title, initialBlocks: initialFromProps, host, themeVars, onSaveDraft, onPublish, onExit, previewHref, onPreview, publishLabel, pageKind, fontsHref, onBlocksChange, externalDirty, height, storeName, themeTokens, onThemeTokensChange, themeSettingsDisabled, themeSettingsNote, exitLabel, pages, frame: frameFromProps, onFrameChange, history }: BlockEditorProps & { apps: ReadonlySet<string> }) {
  useFontLink(fontsHref);
  // The canvas owns the document once mounted: a refetch after saving must not reset it.
  const [initialBlocks] = useState(initialFromProps);
  const blocksRef = useRef<BlockInstance[]>(initialBlocks);
  const puckRef = useRef<PuckGetter | null>(null);
  const setPuckGetter = useCallback((get: PuckGetter) => {
    puckRef.current = get;
  }, []);
  const overrides = useMemo(
    () => ({
      header: EditorHeader,
      outline: OutlineWithActions,
      puck: ({ children }: { children: ReactNode }) => (
        <>
          <PuckBridge onReady={setPuckGetter} />
          <SectionActionsProvider>{children}</SectionActionsProvider>
        </>
      ),
    }),
    [setPuckGetter],
  );
  const [dirty, setDirty] = useState(false);
  // History preview: the canvas shows an old version while this is set. Edits, saves and publishes are refused meanwhile,
  // so an old version can never be saved over the page by accident; leaving the preview puts the page's own data back.
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const previewRef = useRef<string | null>(null);
  const snapshotRef = useRef<{ data: PuckData; dirty: boolean } | null>(null);
  const skipDirtyRef = useRef(false);
  // What is happening right now ("Saving…"), shown with a spinner; null when idle.
  const [working, setWorking] = useState<Working | null>(null);
  const busy = working !== null;
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [renderData, setRenderData] = useState<EditorRenderData>({ data: {}, media: {} });
  // URLs of the files chosen in this session: the field and the canvas show them at once, and a slower refresh of the
  // render data can never make a picture disappear again.
  const [pickedMedia, setPickedMedia] = useState<Record<string, string>>({});
  const editorHost = useMemo<BlockEditorHost>(() => {
    const pick = host.pickMedia;
    if (!pick) return host;
    return {
      ...host,
      pickMedia: async (opts) => {
        const assets = await pick(opts);
        if (assets?.length) setPickedMedia((m) => ({ ...m, ...Object.fromEntries(assets.map((a) => [a.id, a.url])) }));
        return assets;
      },
    };
  }, [host]);
  const mergedRenderData = useMemo(() => ({ ...renderData, media: { ...pickedMedia, ...renderData.media } }), [renderData, pickedMedia]);
  const frame = useMemo(
    () => ({
      header: pageKind === "header" || pageKind === "marketingHeader" ? [] : (frameFromProps?.header ?? []),
      footer: pageKind === "footer" || pageKind === "marketingFooter" ? [] : (frameFromProps?.footer ?? []),
    }),
    [frameFromProps, pageKind],
  );
  const frameBlocks = useMemo(() => [...frame.header, ...frame.footer], [frame]);
  const frameBlocksRef = useRef(frameBlocks);
  useEffect(() => {
    frameBlocksRef.current = frameBlocks;
  }, [frameBlocks]);
  const frameSig = useMemo(() => dataSignature(frameBlocks), [frameBlocks]);
  const [sig, setSig] = useState(() => dataSignature(initialBlocks));

  const config = useMemo(() => buildPuckConfig({ themeVars: themeVars ?? {}, apps, ...(pageKind ? { pageKind } : {}) }), [themeVars, pageKind, apps]);
  // The theme tab is a Puck sidebar plugin in the same rail as Blocks and Outline, listed first (on top).
  const themeEnabled = Boolean(themeTokens && onThemeTokensChange);
  const frameEditable = Boolean(onFrameChange);
  const website = pageKind === "marketing" || pageKind === "marketingHeader" || pageKind === "marketingFooter" || pageKind === "marketingBlogArchive" || pageKind === "marketingBlogPost";
  const historyEnabled = Boolean(history);
  const withHistory = useCallback(
    (list: Plugin[]): Plugin[] => (historyEnabled ? [...list, { name: "history", label: "History", icon: <HistoryIcon />, render: HistoryPanelFromContext }] : list),
    [historyEnabled],
  );
  const basePlugins = useMemo<Plugin[] | undefined>(
    () =>
      website && frameEditable
        ? [
            // The website has one fixed design: the Theme tab holds the announcement bar, then its header and footer.
            // The header and footer are edited as pages of their own, from the page switcher.
            { name: "theme-settings", label: "Theme", icon: <ThemeIcon />, render: WebsiteThemePanel },
            blocksPlugin(),
            outlinePlugin(),
          ]
        : themeEnabled || frameEditable
        ? [
            ...(themeEnabled ? [{ name: "theme-settings", label: "Theme", icon: <ThemeIcon />, render: ThemePanelFromContext }] : []),
            ...(frameEditable
              ? [
                  { name: "general-settings", label: "General", icon: <GeneralIcon />, render: GeneralPanel },
                  { name: "header-settings", label: "Header", icon: <HeaderIcon />, render: HeaderPanel },
                  { name: "footer-settings", label: "Footer", icon: <FooterIcon />, render: FooterPanel },
                ]
              : []),
            blocksPlugin(),
            outlinePlugin(),
          ]
        : undefined,
    [themeEnabled, frameEditable, website],
  );
  const plugins = useMemo(() => (basePlugins ? withHistory(basePlugins) : historyEnabled ? withHistory([blocksPlugin(), outlinePlugin()]) : undefined), [basePlugins, withHistory, historyEnabled]);
  // Header and Footer tabs: a change goes to the host as the whole new block list for that part.
  const frameEdit = useMemo(
    () =>
      onFrameChange && frameFromProps
        ? {
            frame,
            editing: pageKind === "header" || pageKind === "marketingHeader" ? ("header" as const) : pageKind === "footer" || pageKind === "marketingFooter" ? ("footer" as const) : null,
            ...(website ? { announcementDefault: "14-day free trial on every plan. No card needed to start." } : {}),
            patch: (part: "header" | "footer", patch: Record<string, unknown>) => {
              const type = website ? (part === "header" ? "MkHeader" : "MkFooter") : part === "header" ? "SiteHeader" : "SiteFooter";
              const list = frameFromProps[part];
              const next = list.map((b) => (b.type === type ? { ...b, props: { ...b.props, ...patch } } : b));
              onFrameChange(part, next);
            },
            setBlocks: (part: "header" | "footer", blocks: BlockInstance[]) => onFrameChange(part, blocks),
          }
        : null,
    [onFrameChange, frameFromProps, frame, pageKind, website],
  );
  const themePanel = useMemo<ThemePanelState | null>(
    () => (themeTokens && onThemeTokensChange ? { tokens: themeTokens, onChange: onThemeTokensChange, disabled: themeSettingsDisabled, note: themeSettingsNote } : null),
    [themeTokens, onThemeTokensChange, themeSettingsDisabled, themeSettingsNote],
  );
  const initialData = useMemo(() => documentToPuck({ version: 1, blocks: initialBlocks }), [initialBlocks]);
  // An archive template opens with its listing selected, so its settings are on the right without hunting for them.
  const mainBlockIndex = initialBlocks.findIndex((b) => MAIN_BLOCKS[pageKind ?? "custom"]?.includes(b.type));

  // Refresh store data (products, images) only when what the widgets show actually changes.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      host
        .loadRenderData([...blocksRef.current, ...frameBlocksRef.current])
        .then((r) => {
          if (!cancelled) setRenderData(r as EditorRenderData);
        })
        .catch(() => {
          /* the canvas just keeps its previous data */
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sig, frameSig, host]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const run = useCallback(async (fn: () => Promise<void>, okText: string, doing: Working) => {
    setWorking(doing);
    setStatus(null);
    try {
      await fn();
      setDirty(false);
      setStatus({ kind: "ok", text: okText });
      return true;
    } catch (e) {
      setStatus({ kind: "error", text: e instanceof Error ? e.message : "Something went wrong" });
      return false;
    } finally {
      setWorking(null);
    }
  }, []);

  const exit = () => {
    if ((dirty || externalDirty) && !window.confirm("You have unsaved changes. Leave without saving?")) return;
    onExit();
  };

  const refusePreview = useCallback(() => {
    if (!previewRef.current) return false;
    setStatus({ kind: "error", text: "You are previewing an old version. Go back to the current page first." });
    return true;
  }, []);
  const save = useCallback(() => {
    if (refusePreview()) return;
    void run(() => onSaveDraft(blocksRef.current), "Draft saved", "save");
  }, [run, onSaveDraft, refusePreview]);
  const publish = useCallback(() => {
    if (refusePreview()) return;
    void run(() => onPublish(blocksRef.current), "Published", "publish");
  }, [run, onPublish, refusePreview]);
  const previewVersion = useCallback((id: string, blocks: BlockInstance[]) => {
    const api = puckRef.current?.();
    if (!api) return;
    if (!previewRef.current) snapshotRef.current = { data: api.appState.data as unknown as PuckData, dirty };
    previewRef.current = id;
    setPreviewingId(id);
    api.dispatch({ type: "setData", data: documentToPuck({ version: 1, blocks }) as never, recordHistory: false });
  }, [dirty]);
  const exitPreview = useCallback(() => {
    const api = puckRef.current?.();
    const snap = snapshotRef.current;
    if (api && snap) {
      skipDirtyRef.current = true;
      api.dispatch({ type: "setData", data: snap.data as never, recordHistory: false });
      setDirty(snap.dirty);
    }
    snapshotRef.current = null;
    previewRef.current = null;
    setPreviewingId(null);
  }, []);
  const historyState = useMemo<HistoryPanelState | null>(
    () => (history ? { host: history, dirty: dirty || Boolean(externalDirty), previewingId, preview: previewVersion, exitPreview } : null),
    [history, dirty, externalDirty, previewingId, previewVersion, exitPreview],
  );
  /** A fresh query value per click, so the browser and any edge cache fetch the page again (a hard refresh). */
  const fresh = (url: string) => {
    try {
      const u = new URL(url, window.location.href);
      u.searchParams.set("_pv", String(Date.now()));
      return u.toString();
    } catch {
      return url;
    }
  };
  const previewKey = `${pageKind ?? "custom"}:${pages?.value ?? title}`;
  const preview = useCallback(async () => {
    if (refusePreview()) return;
    if (!onPreview && !previewHref) {
      if (dirty) await run(() => onSaveDraft(blocksRef.current), "Draft saved", "save");
      return;
    }
    const tab = claimPreviewTab(previewKey);
    const needsSave = dirty || Boolean(onPreview && externalDirty);
    const saved = !needsSave || (await run(() => onSaveDraft(blocksRef.current), "Draft saved", "save"));
    if (!saved) {
      tab.cancel();
      return;
    }
    setWorking("preview");
    try {
      const url = onPreview ? await onPreview() : previewHref;
      if (!url) {
        tab.cancel();
      } else {
        const address = fresh(url);
        const outcome = await tab.show(address);
        if (outcome === "blocked") {
          // The browser blocked the tab: try once more now, and say where the preview is either way.
          window.open(address, "_blank", "noopener");
          setStatus({ kind: "ok", text: `Preview ready: ${url}` });
        } else {
          setStatus({ kind: "ok", text: outcome === "updated" ? "Updated your open preview tab" : "Preview opened in a new tab" });
        }
      }
    } catch (e) {
      tab.cancel();
      setStatus({ kind: "error", text: e instanceof Error ? e.message : "Could not create the preview" });
    } finally {
      setWorking(null);
    }
  }, [dirty, externalDirty, run, onSaveDraft, onPreview, previewHref, refusePreview, previewKey]);
  const headerState: EditorHeaderState = {
    backLabel: exitLabel ?? "Exit",
    onBack: exit,
    pages,
    title,
    busy,
    working,
    dirty: dirty || Boolean(externalDirty),
    status,
    note: publishLabel,
    onSaveDraft: save,
    onPublish: publish,
    onPreview: previewHref || onPreview ? () => void preview() : undefined,
  };

  const globalColors = useMemo(() => extractGlobalColors(themeTokens, themeVars), [themeTokens, themeVars]);

  return (
    <HostContext.Provider value={editorHost}>
      <ThemeColorsContext.Provider value={globalColors}>
      <ThemePanelContext.Provider value={themePanel}>
      <EditorHeaderContext.Provider value={headerState}>
      <FrameContext.Provider value={frame}>
      <FrameEditContext.Provider value={frameEdit}>
      <RenderDataContext.Provider value={{ ...mergedRenderData, storeName }}>
      <HistoryPanelContext.Provider value={historyState}>
        <div style={{ height: height ?? "100vh" }}>
          <Puck
            config={config}
            data={initialData as never}
            viewports={[...VIEWPORTS]}
            ui={{
              // Open on the Desktop preview, scaled to fit the editor, rather than at whatever width the pane happens to be.
              viewports: { current: DEFAULT_VIEWPORT, controlsVisible: true, options: [...VIEWPORTS] },
              ...(plugins ? { plugin: { current: "blocks" } } : {}),
              ...(mainBlockIndex >= 0 ? { itemSelector: { index: mainBlockIndex, zone: "root:default-zone" } } : {}),
            }}
            {...(plugins ? { plugins } : {})}
            headerTitle={title}
            onChange={(d) => {
              // The canvas is showing an old version: nothing it reports may reach the page's own blocks.
              if (previewRef.current) return;
              const blocks = puckToDocument(d as unknown as PuckData).blocks;
              blocksRef.current = blocks;
              onBlocksChange?.(blocks);
              if (skipDirtyRef.current) skipDirtyRef.current = false;
              else setDirty(true);
              setSig(dataSignature(blocks));
            }}
            onPublish={publish}
            overrides={overrides as never}
            onAction={(action, newState) => {
              // A store widget dropped on the page itself arrives inside Section > Container (new drops only; moves, duplicates
              // and drops into an existing Section / Container are left as they are).
              if (action.type !== "insert" || action.destinationZone !== ROOT_ZONE) return;
              const dropped = (newState.data.content[action.destinationIndex] as PuckItem | undefined)?.props.id;
              if (!dropped) return;
              queueMicrotask(() => {
                const api = puckRef.current?.();
                const next = api ? wrapDroppedWidget(api.appState.data as unknown as PuckData, dropped) : null;
                if (api && next) api.dispatch({ type: "setData", data: { content: next.content } as never, recordHistory: false });
              });
            }}
          />
        </div>
      </HistoryPanelContext.Provider>
      </RenderDataContext.Provider>
      </FrameEditContext.Provider>
      </FrameContext.Provider>
      </EditorHeaderContext.Provider>
      </ThemePanelContext.Provider>
      </ThemeColorsContext.Provider>
    </HostContext.Provider>
  );
}
