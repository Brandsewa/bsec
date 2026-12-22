import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Eye, Palette, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ThemeLibraryItem } from "@bs/contracts";
import { Button, ConfirmDialog, EmptyState, PageContainer, PageHeader, PageSkeleton, ScrollTabs, toast } from "@bs/ui";
import { orpc, client } from "../../../lib/orpc.ts";
import { openThemePreview } from "../../../lib/theme-preview.ts";

type Tab = "installed" | "library";
type Act = "install" | "activate" | "publish" | "delete";
interface ThemeSearch {
  tab?: Tab | undefined;
  /** An action asked for on a theme preview page, confirmed here. */
  act?: Act | undefined;
  ref?: string | undefined;
}

export const Route = createFileRoute("/_store/online-store/theme-library")({
  validateSearch: (raw: Record<string, unknown>): ThemeSearch => ({
    ...(raw["tab"] === "library" ? { tab: "library" as const } : {}),
    ...(raw["act"] === "install" || raw["act"] === "activate" || raw["act"] === "publish" ? { act: raw["act"] } : {}),
    ...(typeof raw["ref"] === "string" ? { ref: raw["ref"] } : {}),
  }),
  pendingComponent: () => <PageSkeleton />,
  component: ThemeLibraryPage,
});

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export function ThemeLibraryPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const queryClient = useQueryClient();
  const library = useQuery(orpc.admin.themes.library.queryOptions());
  const copies = useQuery(orpc.admin.themes.copies.queryOptions());
  const pages = useQuery(orpc.admin.pages.list.queryOptions());
  const tab: Tab = search.tab ?? "installed";
  // The question stays filled in while its box closes; `open` says whether it is showing.
  const [asked, setAsked] = useState<{ act: Act; ref: string } | null>(() => (search.act && search.ref ? { act: search.act, ref: search.ref } : null));
  const [open, setOpen] = useState(asked !== null);
  const ask = (next: { act: Act; ref: string }) => {
    setAsked(next);
    setOpen(true);
  };

  const setTab = (next: Tab) => void navigate({ to: "/online-store/theme-library", search: next === "library" ? { tab: next } : {}, replace: true });
  const closeAsk = () => {
    setOpen(false);
    if (search.act) void navigate({ to: "/online-store/theme-library", search: search.tab ? { tab: search.tab } : {}, replace: true });
  };
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: orpc.admin.themes.key() }), queryClient.invalidateQueries({ queryKey: orpc.admin.pages.list.key() })]);
  const customiseCopy = (copyId: string) => void navigate({ to: "/online-store/themes/$copyId", params: { copyId } });

  const run = useMutation({
    mutationFn: async ({ act, ref }: { act: Act; ref: string }) => {
      if (act === "install") return `${(await client.admin.themes.install({ code: ref })).name} is installed. Customise it, then publish when you are ready.`;
      if (act === "activate") return `"${(await client.admin.themes.activate({ code: ref })).name}" is now your theme. The one you had before is in your installed themes.`;
      if (act === "publish") {
        await client.admin.themes.publishCopy({ id: ref });
        return "Published. The theme you had before is in your installed themes.";
      }
      await client.admin.themes.deleteCopy({ id: ref });
      return "Theme deleted.";
    },
    onSuccess: async (message, { act }) => {
      toast.success(message);
      setOpen(false);
      await refresh();
      if (search.act || act === "install" || act === "activate") void navigate({ to: "/online-store/theme-library", search: {}, replace: true });
    },
    onError: (err: Error) => toast.error(err.message),
  });
  const update = useMutation({
    mutationFn: () => client.admin.themes.installUpdate(),
    onSuccess: async (res) => {
      toast.success(res.existed ? `${res.name} is already installed below.` : `${res.name} is installed below. Your live theme has not changed.`);
      await refresh();
    },
    onError: (err: Error) => toast.error(`Could not update: ${err.message}`),
  });

  const home = pages.data?.find((p) => p.type === "home" || p.slug === "home");
  const current = library.data?.find((t) => t.isCurrent);
  const installed = copies.data ?? [];
  const failed = library.error ?? copies.error;
  const askedName = !asked
    ? ""
    : asked.act === "publish" || asked.act === "delete"
      ? (installed.find((c) => c.id === asked.ref)?.name ?? "this theme")
      : (library.data?.find((t) => t.code === asked.ref)?.name ?? "this theme");
  const COPY: Record<Act, { title: string; description: string; confirm: string }> = {
    install: { title: `Install "${askedName}"?`, description: "It is added to your installed themes. Your store does not change until you publish it.", confirm: "Install" },
    activate: { title: `Activate "${askedName}"?`, description: "Your store will use this theme. The one in use now moves to your installed themes. Products, orders and settings are not affected.", confirm: "Activate theme" },
    publish: { title: `Publish "${askedName}"?`, description: "Your store will use this theme. The one in use now moves to your installed themes.", confirm: "Publish theme" },
    delete: { title: `Delete "${askedName}"?`, description: "This theme and the changes saved in it are removed. Your live theme is not affected. This cannot be undone.", confirm: "Delete theme" },
  };

  return (
    <PageContainer size="full">
      <PageHeader title="Themes" description="Your store uses one live theme. Installed themes are yours to customise and publish; your store changes only when you publish." />

      <ScrollTabs
        value={tab}
        onChange={(v) => setTab(v as Tab)}
        tabs={[
          { id: "installed", label: "Installed" },
          { id: "library", label: "Theme library" },
        ]}
      />

      {failed ? (
        <div role="alert" className="mt-4 flex flex-col items-start gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-4">
          <p className="text-sm font-medium text-foreground">Could not load themes</p>
          <p className="text-sm text-foreground-2">{failed.message}</p>
          <Button size="sm" onClick={() => void refresh()}>
            <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
            Retry
          </Button>
        </div>
      ) : !library.data || !copies.data ? (
        <PageSkeleton />
      ) : tab === "installed" ? (
        <div className="mt-4 grid gap-4">
          <section aria-labelledby="live-theme" className="rounded-lg border border-primary bg-muted/30 p-4">
            <h2 id="live-theme" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Live theme</h2>
            {current ? (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                    {current.name}
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600">
                      <CheckCircle2 className="size-3" aria-hidden /> Version {current.installedVersion}
                    </span>
                  </p>
                  {current.updateAvailable ? (
                    <p className="mt-1 text-xs text-muted-foreground">Version {current.version} is available. Updating installs it below with your changes; your store does not change until you publish it.</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {current.updateAvailable ? (
                    <Button size="sm" loading={update.isPending} onClick={() => update.mutate()}>
                      Update
                    </Button>
                  ) : null}
                  <Button size="sm" onClick={() => void openThemePreview({ kind: "live" })}>
                    <Eye className="mr-1.5 size-3.5" aria-hidden /> Preview
                  </Button>
                  <Button size="sm" variant="primary" disabled={!home} onClick={() => home && void navigate({ to: "/online-store/editor/$pageId", params: { pageId: home.id } })}>
                    Customise
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No theme from the library yet. Choose one in the Theme library.</p>
            )}
          </section>

          <section aria-labelledby="installed-themes" className="rounded-lg border border-border bg-muted/30 p-4">
            <h2 id="installed-themes" className="text-sm font-semibold text-foreground">Installed themes</h2>
            <p className="text-xs text-muted-foreground">Not visible to shoppers. Each keeps its own design.</p>
            {installed.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Nothing installed. Install a theme from the Theme library.</p>
            ) : (
              <ul className="mt-2 divide-y divide-border">
                {installed.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-foreground" title={c.name}>{c.name}</span>
                      <span className="block text-xs text-muted-foreground">Added {when(c.createdAt)}</span>
                    </span>
                    <span className="flex flex-wrap gap-2">
                      <Button size="sm" aria-label={`Preview ${c.name}`} onClick={() => void openThemePreview({ kind: "copy", ref: c.id })}>
                        Preview
                      </Button>
                      <Button size="sm" aria-label={`Customise ${c.name}`} onClick={() => customiseCopy(c.id)}>
                        Customise
                      </Button>
                      <Button size="sm" variant="primary" aria-label={`Publish ${c.name}`} onClick={() => ask({ act: "publish", ref: c.id })}>
                        Publish
                      </Button>
                      <Button size="sm" variant="ghost" aria-label={`Delete ${c.name}`} onClick={() => ask({ act: "delete", ref: c.id })}>
                        <Trash2 className="size-3.5" aria-hidden />
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : library.data.length === 0 ? (
        <EmptyState icon={Palette} title="No themes available yet" description="The platform has not published a theme yet. Check back soon." />
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {library.data.map((t: ThemeLibraryItem) => (
            <article key={t.code} className="flex flex-col rounded-lg border border-border bg-muted/30">
              <div className="flex aspect-[16/9] items-center justify-center rounded-t-lg bg-muted text-muted-foreground">
                <Palette className="size-10" aria-hidden />
              </div>
              <div className="flex flex-1 flex-col gap-3 p-4">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">{t.name}</h2>
                  {t.description ? <p className="mt-1 text-sm text-foreground-2">{t.description}</p> : null}
                </div>
                {t.features.length > 0 ? (
                  <ul className="flex flex-wrap gap-1.5">
                    {t.features.map((f) => (
                      <li key={f} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-foreground-2">{f}</li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  <Button size="sm" aria-label={`Preview ${t.name}`} onClick={() => void openThemePreview({ kind: "template", ref: t.code })}>
                    <Eye className="mr-1.5 size-3.5" aria-hidden /> Preview
                  </Button>
                  <Button size="sm" aria-label={`Install ${t.name}`} onClick={() => ask({ act: "install", ref: t.code })}>
                    Install
                  </Button>
                  {t.isCurrent ? null : (
                    <Button size="sm" variant="primary" aria-label={`Activate ${t.name}`} onClick={() => ask({ act: "activate", ref: t.code })}>
                      Activate
                    </Button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={open}
        onOpenChange={(next) => !next && closeAsk()}
        title={asked ? COPY[asked.act].title : ""}
        description={asked ? COPY[asked.act].description : ""}
        confirmLabel={asked ? COPY[asked.act].confirm : ""}
        destructive={asked?.act === "delete"}
        pending={run.isPending}
        onConfirm={() => asked && run.mutate(asked)}
      />
    </PageContainer>
  );
}
