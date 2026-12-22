import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Laptop, Palette, RotateCcw, Smartphone } from "lucide-react";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BlocksPreview, useFontLink } from "@bs/block-editor/preview";
import { THEME_PAGE_LABELS, buildSampleRenderData, computeThemeTokens, googleFontsHref, type BlockData, type BlockInstance } from "@bs/blocks";
import type { ThemeLibraryItem, ThemeView } from "@bs/contracts";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  PageContainer,
  PageHeader,
  PageSkeleton,
  toast,
} from "@bs/ui";
import { client, orpc } from "../../../lib/orpc.ts";
import { storeHost } from "../../../components/page-editor/host.ts";

export const Route = createFileRoute("/_store/online-store/theme-library")({
  pendingComponent: () => <PageSkeleton />,
  component: ThemeLibraryPage,
});

export function ThemeLibraryPage() {
  const navigate = useNavigate();
  const { store } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const libraryQuery = useQuery(orpc.admin.themes.library.queryOptions());
  const pagesQuery = useQuery(orpc.admin.pages.list.queryOptions());
  const [previewing, setPreviewing] = useState<ThemeLibraryItem | null>(null);
  const [activating, setActivating] = useState<ThemeLibraryItem | null>(null);

  const activate = useMutation(
    orpc.admin.themes.activate.mutationOptions({
      onSuccess: async (res) => {
        toast.success(`"${res.name}" is now your theme. The one you had before is in Saved copies.`);
        setActivating(null);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: orpc.admin.themes.library.key() }),
          queryClient.invalidateQueries({ queryKey: orpc.admin.themes.get.key() }),
          queryClient.invalidateQueries({ queryKey: orpc.admin.pages.list.key() }),
        ]);
      },
      onError: (err: Error) => toast.error(`Could not activate theme: ${err.message}`),
    }),
  );

  const copiesQuery = useQuery(orpc.admin.themes.copies.queryOptions());
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.admin.themes.key() });
  /** The update or a saved copy, waiting to be previewed and published. */
  const [pending, setPending] = useState<{ view: ThemeView; copyId: string | null } | null>(null);
  const prepare = useMutation({
    mutationFn: () => client.admin.themes.prepareUpdate(),
    onSuccess: (view) => {
      setPending({ view, copyId: null });
      void refresh();
    },
    onError: (err: Error) => toast.error(`Could not prepare the update: ${err.message}`),
  });
  const openCopy = useMutation({
    mutationFn: async (id: string) => ({ view: await client.admin.themes.previewCopy({ id }), copyId: id }),
    onSuccess: setPending,
    onError: (err: Error) => toast.error(`Could not open the copy: ${err.message}`),
  });
  const publishPending = useMutation({
    mutationFn: (copyId: string | null) => (copyId ? client.admin.themes.publishCopy({ id: copyId }) : client.admin.themes.publishUpdate()),
    onSuccess: async () => {
      toast.success("Published. The theme you had before is in Saved copies.");
      setPending(null);
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: orpc.admin.pages.list.key() })]);
    },
    onError: (err: Error) => toast.error(`Could not publish: ${err.message}`),
  });

  const homePage = pagesQuery.data?.find((p) => p.type === "home" || p.slug === "home");
  const openPage = (pageId: string) => void navigate({ to: "/online-store/editor/$pageId", params: { pageId } });
  const customise = () => {
    if (homePage) openPage(homePage.id);
  };

  return (
    <PageContainer size="full">
      <PageHeader
        title="Themes"
        description="Pick a theme, then customise every section of your storefront with the visual editor. Your changes stay in a draft until you publish."
      />

      {libraryQuery.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-4">
          <p className="text-sm font-medium text-foreground">Could not load themes</p>
          <p className="text-sm text-foreground-2">{libraryQuery.error.message}</p>
          <Button size="sm" onClick={() => void libraryQuery.refetch()}>
            <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
            Retry
          </Button>
        </div>
      ) : !libraryQuery.data ? (
        <PageSkeleton />
      ) : libraryQuery.data.length === 0 ? (
        <EmptyState icon={Palette} title="No themes available yet" description="The platform has not published a theme yet. Check back soon." />
      ) : (
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {libraryQuery.data.map((t) => (
            <article key={t.code} className={`flex flex-col rounded-lg border bg-muted/30 ${t.isCurrent ? "border-primary" : "border-border"}`}>
              <div className="flex aspect-[16/9] items-center justify-center rounded-t-lg bg-muted text-muted-foreground">
                <Palette className="size-10" aria-hidden />
              </div>
              <div className="flex flex-1 flex-col gap-3 p-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-foreground">{t.name}</h2>
                    {t.isCurrent ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600">
                        <CheckCircle2 className="size-3" aria-hidden /> Current theme
                      </span>
                    ) : null}
                    {t.updateAvailable ? (
                      <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-600">Newer version available</span>
                    ) : null}
                  </div>
                  {t.description ? <p className="mt-1 text-sm text-foreground-2">{t.description}</p> : null}
                </div>
                {t.features.length > 0 ? (
                  <ul className="flex flex-wrap gap-1.5">
                    {t.features.map((f) => (
                      <li key={f} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-foreground-2">
                        {f}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {t.updateAvailable ? (
                  <p className="text-xs text-muted-foreground">Updating saves a copy of your theme, then shows the new version with your changes. Your store changes only when you publish it.</p>
                ) : null}
                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  <Button size="sm" onClick={() => setPreviewing(t)}>
                    Preview
                  </Button>
                  {t.isCurrent ? (
                    <Button size="sm" variant="primary" disabled={!homePage} onClick={customise}>
                      Customise
                    </Button>
                  ) : null}
                  {t.updateAvailable ? (
                    <Button size="sm" loading={prepare.isPending} onClick={() => prepare.mutate()}>
                      Update theme
                    </Button>
                  ) : null}
                  {!t.isCurrent ? (
                    <Button size="sm" variant="primary" onClick={() => setActivating(t)}>
                      Activate
                    </Button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {copiesQuery.data && copiesQuery.data.length > 0 ? (
        <section aria-labelledby="theme-copies" className="mt-6 rounded-lg border border-border bg-muted/30 p-4">
          <h2 id="theme-copies" className="text-sm font-semibold text-foreground">Saved copies</h2>
          <p className="text-xs text-muted-foreground">Your theme as it was before an update or a switch. Publish one to go back to it.</p>
          <ul className="mt-2 divide-y divide-border">
            {copiesQuery.data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate text-foreground" title={c.name}>{c.name}</span>
                  <span className="block text-xs text-muted-foreground">{new Date(c.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                </span>
                <Button size="sm" disabled={openCopy.isPending} aria-label={`Preview ${c.name}`} onClick={() => openCopy.mutate(c.id)}>
                  Preview
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Dialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <DialogContent className="flex h-[80vh] w-[80vw] max-w-[80vw] flex-col gap-3 sm:max-w-[80vw]">
          {pending ? (
            <>
              <DialogHeader>
                <DialogTitle>{pending.copyId ? pending.view.name : `${pending.view.name}: updated version`}</DialogTitle>
                <DialogDescription>{pending.copyId ? "A saved copy of your theme." : "The new version with your changes carried over."} Your store does not change until you publish.</DialogDescription>
              </DialogHeader>
              <ThemePreviewBody view={pending.view} storeName={store?.name} />
              <DialogFooter>
                <DialogClose asChild>
                  <Button>Close</Button>
                </DialogClose>
                <Button variant="primary" loading={publishPending.isPending} onClick={() => publishPending.mutate(pending.copyId)}>
                  Publish
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <ThemePreviewDialog storeName={store?.name} theme={previewing} onClose={() => setPreviewing(null)} onActivate={(t) => { setPreviewing(null); setActivating(t); }} />

      <Dialog open={!!activating} onOpenChange={(open) => !open && setActivating(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{`Activate "${activating?.name}"?`}</DialogTitle>
            <DialogDescription>
              Your colours, fonts, buttons, header, footer and the home, collection and product pages will use this theme. The theme you use now is saved in Saved copies, so you can switch back. Your products, orders and settings are not affected.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button variant="primary" loading={activate.isPending} onClick={() => activating && activate.mutate({ code: activating.code })}>
              Activate theme
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

const PREVIEW_PAGES = ["home", "collection", "product"] as const;

/** Sample products and collections stand in wherever the store has none yet, so a theme never previews as a shell. */
const previewHost = (media: Record<string, string>) => ({
  async loadRenderData(blocks: unknown[]) {
    const own = (await storeHost.loadRenderData(blocks)) as { data: Record<string, BlockData>; media: Record<string, string> };
    const sample = buildSampleRenderData(blocks as BlockInstance[]);
    const data = { ...own.data };
    for (const [id, fallback] of Object.entries(sample.data)) {
      const d = data[id];
      const empty =
        !d ||
        (d.kind === "products" && d.products.length === 0) ||
        (d.kind === "product-tabs" && d.tabs.every((t) => t.products.length === 0)) ||
        (d.kind === "collections" && d.collections.length === 0);
      if (empty) data[id] = fallback;
    }
    return { data, media: { ...own.media, ...media } };
  },
});

function ThemePreviewBody({ view, storeName }: { view: ThemeView; storeName?: string | undefined }) {
  const [mobile, setMobile] = useState(false);
  const [pageKey, setPageKey] = useState<(typeof PREVIEW_PAGES)[number]>("home");
  // The preview uses the theme's own colours, fonts and buttons: that is what publishing it gives you.
  const vars = useMemo(() => computeThemeTokens(null, view.tokens as never), [view]);
  const host = useMemo(() => previewHost(view.media), [view]);
  useFontLink(googleFontsHref(view.tokens as never));
  const pages = view.pages as Record<string, BlockInstance[]>;
  const available = PREVIEW_PAGES.filter((k) => (pages[k]?.length ?? 0) > 0);
  const shown = available.includes(pageKey) ? pageKey : "home";
  const blocks = useMemo(() => [...(pages["header"] ?? []), ...(pages[shown] ?? []), ...(pages["footer"] ?? [])], [pages, shown]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Page" className="flex gap-1 rounded-md border border-border p-0.5">
          {available.map((k) => (
            <Button key={k} role="tab" aria-selected={shown === k} size="sm" variant="ghost" className="aria-selected:bg-foreground aria-selected:text-background aria-selected:hover:bg-foreground" onClick={() => setPageKey(k)}>
              {THEME_PAGE_LABELS[k]}
            </Button>
          ))}
        </div>
        <div role="tablist" aria-label="Screen size" className="flex gap-1 rounded-md border border-border p-0.5">
          <Button role="tab" aria-selected={!mobile} size="sm" variant="ghost" className="aria-selected:bg-foreground aria-selected:text-background aria-selected:hover:bg-foreground" onClick={() => setMobile(false)}>
            <Laptop className="mr-1.5 size-3.5" aria-hidden /> Desktop
          </Button>
          <Button role="tab" aria-selected={mobile} size="sm" variant="ghost" className="aria-selected:bg-foreground aria-selected:text-background aria-selected:hover:bg-foreground" onClick={() => setMobile(true)}>
            <Smartphone className="mr-1.5 size-3.5" aria-hidden /> Mobile
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border bg-background">
        <BlocksPreview blocks={blocks} host={host} themeVars={vars} storeName={storeName} width={mobile ? 375 : undefined} />
      </div>
    </>
  );
}

function ThemePreviewDialog({
  theme,
  storeName,
  onClose,
  onActivate,
}: {
  theme: ThemeLibraryItem | null;
  storeName?: string | undefined;
  onClose: () => void;
  onActivate: (t: ThemeLibraryItem) => void;
}) {
  const previewQuery = useQuery({
    ...orpc.admin.themes.preview.queryOptions({ input: { code: theme?.code ?? "" } }),
    enabled: !!theme,
  });

  return (
    <Dialog open={!!theme} onOpenChange={(open) => !open && onClose()}>
      {/* About 80% of the screen so the theme is seen at a real desktop width; the preview area takes the spare height. */}
      <DialogContent className="flex h-[80vh] w-[80vw] max-w-[80vw] flex-col gap-3 sm:max-w-[80vw]">
        <DialogHeader>
          <DialogTitle>{theme?.name} preview</DialogTitle>
          <DialogDescription>The theme as designed, with sample products where you have none. Activating it leaves its sample pictures behind for you to add your own.</DialogDescription>
        </DialogHeader>
        {previewQuery.isError ? (
          <p role="alert" className="p-4 text-sm text-foreground-2">Could not load the preview: {previewQuery.error.message}</p>
        ) : !previewQuery.data ? (
          <PageSkeleton />
        ) : (
          <ThemePreviewBody view={previewQuery.data} storeName={storeName} />
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button>Close</Button>
          </DialogClose>
          {theme && !theme.isCurrent ? (
            <Button variant="primary" onClick={() => onActivate(theme)}>
              Activate
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
