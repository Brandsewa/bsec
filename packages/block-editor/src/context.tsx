import { createContext, useContext } from "react";
import type { BlockData, BlockInstance } from "@bs/blocks";

export type MediaKind = "image" | "video" | "document";

/** What the editor needs from its host app (admin or super admin). Keeps this package app-agnostic. */
export interface MediaAsset {
  id: string;
  url: string;
  alt?: string | null | undefined;
  kind?: MediaKind | undefined;
  filename?: string | null | undefined;
  mime?: string | undefined;
  thumbnailUrl?: string | null | undefined;
}

export interface EditorCustomField {
  key: string;
  name: string;
  type: string;
}

export interface BlockEditorHost {
  /** Store data + media URLs for the blocks currently on the canvas (products, collections, images). */
  loadRenderData(blocks: unknown[]): Promise<{ data: Record<string, unknown>; media: Record<string, string> }>;
  /** Shared media library picker. Opens the host app's media picker dialog. */
  pickMedia?: ((opts: {
    accept: ("image" | "video" | "document")[];
    multiple?: boolean | undefined;
    max?: number | undefined;
    selected?: string[] | undefined;
  }) => Promise<MediaAsset[]>) | undefined;
  /** @deprecated Use pickMedia. Kept for backwards compatibility. */
  listMedia?: (() => Promise<MediaAsset[]>) | undefined;
  /** @deprecated Use pickMedia. Kept for backwards compatibility. */
  uploadMedia?: ((file: File) => Promise<MediaAsset>) | undefined;
  /** Available navigation menus for header/footer menu selection. */
  listMenus?: (() => Promise<Array<{ handle: string; title: string }>>) | undefined;
  /** The store's saved forms (active and off), for the Form block's picker. Hosts without a store leave it out. */
  listForms?: (() => Promise<Array<{ handle: string; title: string }>>) | undefined;
  /** The store's lookbooks, or null while the Lookbook app is off. Hosts without a store leave it out. */
  listLookbooks?: (() => Promise<Array<{ handle: string; title: string; kind: "looks" | "rail" }> | null>) | undefined;
  /** The store's published collections, for the collection pickers. Hosts without a store leave it out. */
  listCollections?: (() => Promise<Array<{ slug: string; title: string }>>) | undefined;
  /** The store's active categories, for the category pickers. Hosts without a store leave it out. */
  listCategories?: (() => Promise<Array<{ slug: string; title: string }>>) | undefined;
  /** The store's active product custom fields, for the custom field picker. Hosts without a store leave it out. */
  listCustomFields?: (() => Promise<EditorCustomField[]>) | undefined;
  /** The store's listed products, for the hand-pick product picker. Hosts without a store leave it out. */
  listProducts?: (() => Promise<Array<{ slug: string; title: string }>>) | undefined;
}

export interface EditorRenderData {
  data: Record<string, BlockData>;
  media: Record<string, string>;
  /** Shown in the header and footer blocks. */
  storeName?: string | undefined;
}

/** The theme's header and footer, drawn (read-only) above and below the page being edited. */
export interface EditorFrame {
  header: BlockInstance[];
  footer: BlockInstance[];
}

export const FrameContext = createContext<EditorFrame | null>(null);

/** What the Header and Footer tabs need: the frame and a way to change the SiteHeader / SiteFooter block's props. */
export interface FrameEdit {
  frame: EditorFrame;
  patch: (part: "header" | "footer", patch: Record<string, unknown>) => void;
  /** Replaces the whole block list of the header or footer (adding or hiding a block such as the announcement bar). */
  setBlocks: (part: "header" | "footer", blocks: BlockInstance[]) => void;
  /** Message a new announcement bar starts with (the store default mentions shipping, which suits a store). */
  announcementDefault?: string | undefined;
  /** The page being edited is itself the header or the footer (its settings are edited on the canvas). */
  editing: "header" | "footer" | null;
}
export const FrameEditContext = createContext<FrameEdit | null>(null);
export const HostContext = createContext<BlockEditorHost | null>(null);
export const RenderDataContext = createContext<EditorRenderData>({ data: {}, media: {} });

export interface GlobalThemeColor {
  key: string;
  label: string;
  hex: string;
  group: "site" | "palette" | "light" | "dark";
}

export const ThemeColorsContext = createContext<GlobalThemeColor[]>([]);

export const useHost = () => useContext(HostContext);
export const useFrame = () => useContext(FrameContext);
export const useFrameEdit = () => useContext(FrameEditContext);
export const useRenderData = () => useContext(RenderDataContext);
export const useThemeGlobalColors = () => useContext(ThemeColorsContext);
