import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Copy, Eye, MoreHorizontal, Palette, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ThemeLibraryItem } from "@bs/contracts";
import { Button, ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, EmptyState, Field, FieldLabel, Input, PageContainer, PageHeader, PageSkeleton, ScrollTabs, toast } from "@bs/ui";
import { orpc, client } from "../../../lib/orpc.ts";
import { openThemePreview } from "../../../lib/theme-preview.ts";

type Tab = "installed" | "library";
type Act = "install" | "activate" | "publish" | "delete" | "update";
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

/** One theme in the installed list: its name and facts on the left, its actions on the right. */
function ThemeRow({ name, meta, badge, notice, children }: { name: string; meta: string; badge?: ReactNode; notice?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
          <span className="truncate" title={name}>{name}</span>
          {badge}
        </p>
        <p className="text-xs text-muted-foreground">{meta}</p>
        {notice}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </li>
  );
}

/** The three-dot menu at the end of a row. The live theme cannot be deleted. */
function RowMenu({ name, onDuplicate, onRename, onDelete }: { name: string; onDuplicate: () => void; onRename: () => void; onDelete?: (() => void) | undefined }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`More actions for ${name}`} />}>
        <MoreHorizontal aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuItem onClick={onDuplicate}>
          <Copy aria-hidden /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onRename}>
          <Pencil aria-hidden /> Rename
        </DropdownMenuItem>
        {onDelete ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <Trash2 aria-hidden /> Delete
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export function ThemeLibraryPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const queryClient = useQueryClient();
  const library = useQuery(orpc.admin.themes.library.queryOptions());
  const copies = useQuery(orpc.admin.themes.copies.queryOptions());
  const liveQuery = useQuery(orpc.admin.themes.live.queryOptions());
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
      if (act === "update") {
        const res = await client.admin.themes.upgrade();
        return `"${res.name}" is updated to version ${res.version}. The one you had before is below.`;
      }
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
  const duplicate = useMutation({
    mutationFn: (id: string | null) => client.admin.themes.duplicate({ id }),
    onSuccess: async (res) => {
      toast.success(`"${res.name}" added. Customise it, then publish when you are ready.`);
      await refresh();
    },
    onError: (err: Error) => toast.error(`Could not duplicate: ${err.message}`),
  });
  const [renaming, setRenaming] = useState<{ id: string | null; name: string } | null>(null);
  const rename = useMutation({
    mutationFn: (v: { id: string | null; name: string }) => client.admin.themes.rename(v),
    onSuccess: async () => {
      toast.success("Theme renamed.");
      setRenaming(null);
      await refresh();
    },
    onError: (err: Error) => toast.error(`Could not rename: ${err.message}`),
  });

  const home = pages.data?.find((p) => p.type === "home" || p.slug === "home");
  const live = liveQuery.data ?? null;
  const installed = copies.data ?? [];
  const failed = library.error ?? copies.error ?? liveQuery.error;
  const libraryName = (code: string) => library.data?.find((t) => t.code === code)?.name;
  const askedName = !asked
    ? ""
    : asked.act === "update"
      ? (live?.name ?? "this theme")
      : asked.act === "publish" || asked.act === "delete"
      ? (installed.find((c) => c.id === asked.ref)?.name ?? "this theme")
      : (library.data?.find((t) => t.code === asked.ref)?.name ?? "this theme");
  const COPY: Record<Act, { title: string; description: string; confirm: string }> = {
    install: { title: `Install "${askedName}"?`, description: "It is added to your installed themes. Your store does not change until you publish it.", confirm: "Install" },
    activate: { title: `Activate "${askedName}"?`, description: "Your store will use this theme. The one in use now moves to your installed themes. Products, orders and settings are not affected.", confirm: "Activate theme" },
    publish: { title: `Publish "${askedName}"?`, description: "Your store will use this theme. The one in use now moves to your installed themes.", confirm: "Publish theme" },
    update: { title: `Update "${askedName}"?`, description: "A copy of your theme as it is now is kept below. Then your live store takes the new version, with your changes carried over. If something is not right, publish the copy to go back.", confirm: "Update theme" },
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
      ) : !library.data || !copies.data || liveQuery.isPending ? (
        <PageSkeleton />
      ) : tab === "installed" ? (
        <div className="mt-4">
          {!live && installed.length === 0 ? (
            <EmptyState icon={Palette} title="No theme yet" description="Choose one in the Theme library." />
          ) : (
            <ul aria-label="Installed themes" className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {live ? (
                <ThemeRow
                  name={live.name}
                  meta={`${libraryName(live.templateCode) ?? "Theme"} · version ${live.version}`}
                  badge={
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="size-3" aria-hidden /> Active
                    </span>
                  }
                  notice={live.updateVersion !== null ? <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">Update available: version {live.updateVersion}</p> : null}
                >
                  {live.updateVersion !== null ? (
                    <Button size="sm" onClick={() => ask({ act: "update", ref: "live" })}>
                      Update
                    </Button>
                  ) : null}
                  <Button size="sm" aria-label={`Preview ${live.name}`} onClick={() => void openThemePreview({ kind: "live" })}>
                    <Eye className="mr-1.5 size-3.5" aria-hidden /> Preview
                  </Button>
                  <Button size="sm" variant="primary" aria-label={`Customise ${live.name}`} disabled={!home} onClick={() => home && void navigate({ to: "/online-store/editor/$pageId", params: { pageId: home.id } })}>
                    Customise
                  </Button>
                  <RowMenu name={live.name} onDuplicate={() => duplicate.mutate(null)} onRename={() => setRenaming({ id: null, name: live.name })} />
                </ThemeRow>
              ) : null}
              {installed.map((c) => (
                <ThemeRow key={c.id} name={c.name} meta={`${libraryName(c.templateCode) ?? "Theme"} · version ${c.templateVersion} · added ${when(c.createdAt)}`}>
                  <Button size="sm" aria-label={`Preview ${c.name}`} onClick={() => void openThemePreview({ kind: "copy", ref: c.id })}>
                    <Eye className="mr-1.5 size-3.5" aria-hidden /> Preview
                  </Button>
                  <Button size="sm" aria-label={`Customise ${c.name}`} onClick={() => customiseCopy(c.id)}>
                    Customise
                  </Button>
                  <Button size="sm" variant="primary" aria-label={`Publish ${c.name}`} onClick={() => ask({ act: "publish", ref: c.id })}>
                    Publish
                  </Button>
                  <RowMenu name={c.name} onDuplicate={() => duplicate.mutate(c.id)} onRename={() => setRenaming({ id: c.id, name: c.name })} onDelete={() => ask({ act: "delete", ref: c.id })} />
                </ThemeRow>
              ))}
            </ul>
          )}
        </div>
      ) : library.data.length === 0 ? (
        <EmptyState icon={Palette} title="No themes available yet" description="The platform has not published a theme yet. Check back soon." />
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {library.data.map((t: ThemeLibraryItem) => (
            <article key={t.code} className={`flex flex-col rounded-lg border bg-card ${t.isCurrent ? "border-primary" : "border-border"}`}>
              <div className="flex aspect-[16/9] items-center justify-center rounded-t-lg bg-muted text-muted-foreground">
                <Palette className="size-10" aria-hidden />
              </div>
              <div className="flex flex-1 flex-col gap-3 p-4">
                <div>
                  <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                    {t.name}
                    {t.isCurrent ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="size-3" aria-hidden /> In use
                      </span>
                    ) : null}
                  </h2>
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

      <Dialog open={renaming !== null} onOpenChange={(next) => !next && setRenaming(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename theme</DialogTitle>
            <DialogDescription>Only you and your staff see this name.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (renaming?.name.trim()) rename.mutate({ id: renaming.id, name: renaming.name.trim() });
            }}
          >
            <Field>
              <FieldLabel htmlFor="theme-name">Theme name</FieldLabel>
              <Input id="theme-name" required maxLength={80} autoFocus value={renaming?.name ?? ""} onChange={(e) => setRenaming((v) => (v ? { ...v, name: e.target.value } : v))} />
            </Field>
            <DialogFooter>
              <Button type="submit" variant="primary" size="sm" loading={rename.isPending}>Save name</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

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
