import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BlockEditor, type BlockEditorHost, type EditorPageKind, type MediaAsset, type ThemeTokens } from "@bs/block-editor";
import { THEME_PAGE_LABELS, computeThemeTokens, googleFontsHref, type BlockInstance } from "@bs/blocks";
import type { MediaKind, ThemeView } from "@bs/contracts";
import { Button, ConfirmDialog, EmptyState, PageContainer, PageSkeleton, toast } from "@bs/ui";
import { MediaPickerDialog } from "@bs/content-admin/media/media-picker-dialog.tsx";
import { client, orpc } from "../../lib/orpc.ts";
import { openThemePreview } from "../../lib/theme-preview.ts";
import { storeHost } from "./host.ts";

const KINDS: Record<string, EditorPageKind> = {
  home: "home",
  collections: "collections",
  collection: "collection",
  product: "product",
  cart: "cart",
  blog: "blogArchive",
  "blog-post": "blogPost",
  header: "header",
  footer: "footer",
};
const ORDER = ["home", "collections", "collection", "product", "cart", "blog", "blog-post", "header", "footer"];
const labelOf = (key: string) => (key in THEME_PAGE_LABELS ? THEME_PAGE_LABELS[key as keyof typeof THEME_PAGE_LABELS] : key);

/** The visual editor on an installed theme: every change is saved to that theme only, until it is published. */
export default function ThemeCopyEditor({ copyId, canPublish, storeName }: { copyId: string; canPublish: boolean; storeName?: string | undefined }) {
  const navigate = useNavigate();
  const exit = () => void navigate({ to: "/online-store/theme-library" });
  // Never refetched while open: the editor holds its own copy of the blocks.
  const query = useQuery({ ...orpc.admin.themes.getCopy.queryOptions({ input: { id: copyId } }), staleTime: Infinity, gcTime: 0 });
  if (query.isError) {
    return (
      <PageContainer size="small">
        <EmptyState title="Could not load this theme" description={query.error.message} action={<Button onClick={exit}>Back to themes</Button>} />
      </PageContainer>
    );
  }
  if (!query.data) return <PageSkeleton />;
  return <Workspace key={copyId} copyId={copyId} theme={query.data} canPublish={canPublish} storeName={storeName} exit={exit} />;
}

function Workspace({ copyId, theme, canPublish, storeName, exit }: { copyId: string; theme: ThemeView; canPublish: boolean; storeName?: string | undefined; exit: () => void }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("home");
  const [pages, setPages] = useState(theme.pages as Record<string, BlockInstance[]>);
  const [tokens, setTokens] = useState(theme.tokens as ThemeTokens);
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [picker, setPicker] = useState<{ accept: MediaKind[]; multiple?: boolean | undefined; max?: number | undefined; selected?: string[] | undefined; resolve: (items: MediaAsset[]) => void } | null>(null);
  const host = useMemo<BlockEditorHost>(
    () => ({
      ...storeHost,
      pickMedia: (opts) => new Promise<MediaAsset[]>((resolve) => setPicker({ accept: opts.accept as MediaKind[], multiple: opts.multiple, max: opts.max, selected: opts.selected, resolve })),
    }),
    [],
  );
  const frame = useMemo(() => ({ header: pages["header"] ?? [], footer: pages["footer"] ?? [] }), [pages]);
  const themeVars = useMemo(() => computeThemeTokens(null, tokens as never), [tokens]);
  const options = ORDER.filter((k) => pages[k]).map((value) => ({ value, label: labelOf(value) }));

  const save = async (next: Record<string, BlockInstance[]>) => {
    await client.admin.themes.saveCopy({ id: copyId, pages: next, tokens: tokens as Record<string, unknown> });
    queryClient.removeQueries({ queryKey: orpc.admin.themes.getCopy.key() });
    setDirty(false);
  };
  const withCurrent = (blocks: BlockInstance[]) => {
    const next = { ...pages, [tab]: blocks };
    setPages(next);
    return next;
  };
  const publish = async () => {
    setPublishing(true);
    try {
      await client.admin.themes.publishCopy({ id: copyId });
      await queryClient.invalidateQueries({ queryKey: orpc.admin.key() });
      toast.success("Published. The theme you had before is in your installed themes.");
      exit();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not publish");
    } finally {
      setPublishing(false);
      setAsking(false);
    }
  };

  return (
    <>
      <BlockEditor
        key={tab}
        title={`${labelOf(tab)} · ${theme.name}`}
        pageKind={KINDS[tab] ?? "custom"}
        initialBlocks={pages[tab] ?? []}
        host={host}
        themeVars={themeVars}
        storeName={storeName}
        fontsHref={googleFontsHref(tokens as never)}
        frame={frame}
        onFrameChange={(part, blocks) => {
          setPages((p) => ({ ...p, [part]: blocks }));
          setDirty(true);
        }}
        onBlocksChange={(blocks) => {
          setPages((p) => ({ ...p, [tab]: blocks }));
          setDirty(true);
        }}
        externalDirty={dirty}
        pages={{ value: tab, options, onChange: setTab }}
        themeTokens={tokens}
        onThemeTokensChange={(t) => {
          setTokens(t);
          setDirty(true);
        }}
        themeSettingsNote="Saved to this theme only. Your store changes when you publish it."
        publishLabel="Not published"
        exitLabel="Themes"
        onExit={exit}
        onSaveDraft={async (blocks) => save(withCurrent(blocks))}
        onPublish={async (blocks) => {
          if (!canPublish) throw new Error("You do not have permission to publish. Save the draft and ask a store owner.");
          await save(withCurrent(blocks));
          setAsking(true);
        }}
        onPreview={async () => {
          await openThemePreview({ kind: "copy", ref: copyId });
          return undefined;
        }}
      />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Publish "${theme.name}"?`}
        description="Your store will use this theme. The one in use now moves to your installed themes."
        confirmLabel="Publish theme"
        pending={publishing}
        onConfirm={() => void publish()}
      />
      <MediaPickerDialog
        open={picker !== null}
        onOpenChange={(open) => {
          if (!open) {
            picker?.resolve([]);
            setPicker(null);
          }
        }}
        accept={picker?.accept}
        multiple={picker?.multiple}
        max={picker?.max}
        selected={picker?.selected}
        onSelect={(items) => {
          picker?.resolve(items.map((m) => ({ id: m.id, url: m.url ?? "", alt: m.alt, kind: m.kind, filename: m.filename, mime: m.mime, thumbnailUrl: m.thumbnailUrl ?? undefined })));
          setPicker(null);
        }}
      />
    </>
  );
}
