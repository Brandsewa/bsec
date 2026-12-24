import { useState, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Download, Pencil, Plus, Settings2, Trash2, Upload } from "lucide-react";
import {
  Button,
  ConfirmDialog,
  CopyableId,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  PageContainer,
  PageHeader,
  PageSkeleton,
  ScrollTabs,
  SimpleSelect,
  StatusBadge,
  toast,
} from "@bs/ui";
import { formatThemeId } from "@bs/contracts";
import { LoadError } from "../components/page-state.tsx";
import { StaticTable } from "../components/parts.tsx";
import { RowMenu } from "../components/row-menu.tsx";
import { client, orpc } from "../lib/orpc.ts";
import { words } from "../lib/format.ts";
import { useHasRole } from "../lib/user-context.tsx";
import { useCreateIntent, useTab } from "../lib/url-intents.ts";

type Tab = "published" | "draft" | "archived";
const TABS: ReadonlyArray<{ key: Tab; label: string; empty: string }> = [
  { key: "published", label: "Published", empty: "No published themes. Publish a draft to offer it to stores." },
  { key: "draft", label: "Drafts", empty: "No drafts. Use New theme to start building one." },
  { key: "archived", label: "Archive", empty: "Nothing archived. Archiving a published theme moves it here and hides it from stores." },
];

const INDUSTRIES = ["general", "fashion", "food", "beauty", "electronics", "home", "other"];

type Theme = Awaited<ReturnType<typeof client.templates.list>>[number];

const status = (t: Theme) => (
  <span className="flex flex-wrap items-center gap-1.5">
    <StatusBadge tone={t.status === "published" ? "success" : t.status === "draft" ? "warning" : "neutral"} label={t.status} />
    {t.status === "published" && t.hasUnpublishedChanges ? <StatusBadge tone="warning" label="Unpublished changes" className="normal-case" /> : null}
  </span>
);

export function Templates() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: templates, isLoading, isError, error, refetch } = useQuery(orpc.templates.list.queryOptions());
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [cloneFrom, setCloneFrom] = useState("");
  const [industry, setIndustry] = useState("general");
  const [description, setDescription] = useState("");
  // Library card details of an existing theme (name, description, industry).
  const [editing, setEditing] = useState<{ code: string; name: string; description: string; industry: string } | null>(null);

  const [tab, setTab] = useTab(["published", "draft", "archived"]);
  const [deleting, setDeleting] = useState<{ code: string; name: string } | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.templates.list.key() });
  const fail = (what: string) => (err: Error) => toast.error(`Could not ${what}: ${err.message}`);
  const fileInput = useRef<HTMLInputElement>(null);

  const importFile = useMutation({
    mutationFn: async (file: File) => {
      let theme: Record<string, unknown>;
      try {
        theme = JSON.parse(await file.text()) as Record<string, unknown>;
      } catch {
        throw new Error("The file is not valid JSON");
      }
      return client.templates.importPackage({ theme });
    },
    onSuccess: async (t) => {
      toast.success(`${t.name} imported as a draft. Preview it in the editor, then publish.`);
      await refresh();
      void navigate({ to: "/templates/$code/editor", params: { code: t.code } });
    },
    onError: fail("import theme"),
  });
  const download = useMutation({
    mutationFn: async (code: string) => {
      const t = await client.templates.get({ code });
      const file = { format: "bs-theme@1", code: t.code, name: t.name, industry: t.industry, ...(t.description ? { description: t.description } : {}), features: t.features, tokens: t.draftTokens, pages: t.draftPages };
      const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${t.code}.json`;
      link.click();
      URL.revokeObjectURL(url);
    },
    onError: fail("download theme"),
  });

  const create = useMutation({
    mutationFn: () => client.templates.create({
        name: name.trim(),
        industry,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(cloneFrom ? { cloneFromCode: cloneFrom } : {}),
      }),
    onSuccess: async (t) => {
      setCreating(false);
      setName("");
      setDescription("");
      await refresh();
      void navigate({ to: "/templates/$code/editor", params: { code: t.code } });
    },
    onError: fail("create theme"),
  });
  const publish = useMutation({
    mutationFn: (code: string) => client.templates.publish({ code }),
    onSuccess: async (r) => {
      toast.success(`Published as version ${r.version}. Stores keep their own customised copy.`);
      await refresh();
    },
    onError: fail("publish theme"),
  });
  const saveDetails = useMutation({
    mutationFn: (v: { code: string; name: string; description: string; industry: string }) =>
      client.templates.updateMeta({ code: v.code, name: v.name.trim(), description: v.description.trim() || null, industry: v.industry }),
    onSuccess: async () => {
      setEditing(null);
      await refresh();
    },
    onError: fail("save details"),
  });
  const remove = useMutation({
    mutationFn: (code: string) => client.templates.delete({ code }),
    onSuccess: async () => {
      toast.success("Theme deleted. Stores that already used it keep their own copy.");
      setDeleting(null);
      await refresh();
    },
    onError: fail("delete theme"),
  });
  const setArchived = useMutation({
    mutationFn: (v: { code: string; archived: boolean }) => client.templates.updateMeta(v),
    onSuccess: async (_t, v) => {
      toast.success(v.archived ? "Archived. It is hidden from stores; stores that use it keep their copy." : "Moved back to Drafts.");
      await refresh();
    },
    onError: fail("update theme"),
  });

  const isAdmin = useHasRole("platform_admin");
  useCreateIntent(isAdmin, () => {
    setTab("draft");
    setCreating(true);
  });

  if (isLoading) return <PageSkeleton />;

  const openEditor = (code: string) => void navigate({ to: "/templates/$code/editor", params: { code } });
  const visible = (templates ?? []).filter((t) => t.status === tab);

  return (
    <PageContainer size="full">
      <PageHeader
        title="Themes"
        description="Designs stores can pick from their dashboard. Build one as a draft, then publish it."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin ? (
              <>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  aria-label="Theme file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) importFile.mutate(file);
                  }}
                />
                <Button size="sm" variant="outline" className="bg-card" loading={importFile.isPending} onClick={() => fileInput.current?.click()}>
                  Import theme file
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setTab("draft");
                    setCreating(true);
                  }}
                >
                  <Plus aria-hidden /> New theme
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      <ScrollTabs value={tab} onChange={(v) => setTab(v as Tab)} tabs={TABS.map((t) => ({ id: t.key, label: t.label, count: (templates ?? []).filter((x) => x.status === t.key).length }))} />

      {isError ? (
        <LoadError error={error} what="the themes" onRetry={() => void refetch()} />
      ) : (
        <StaticTable
          rows={visible}
          getRowId={(t) => t.code}
          {...(isAdmin ? { onOpen: (t: Theme) => openEditor(t.code) } : {})}
          empty={{ title: tab === "archived" ? "Nothing archived" : `No ${tab === "draft" ? "drafts" : "published themes"}`, description: TABS.find((x) => x.key === tab)?.empty ?? "" }}
          columns={[
            {
              id: "theme",
              header: "Theme",
              cell: (t) => (
                <div className="max-w-md">
                  <div className="font-medium text-foreground">{t.name}</div>
                  {t.description ? <div className="line-clamp-2 text-xs text-muted-foreground">{t.description}</div> : null}
                </div>
              ),
            },
            { id: "id", header: "Theme ID", cell: (t) => <CopyableId value={formatThemeId(t.themeNumber)} label="Copy theme ID" /> },
            { id: "industry", header: "Best for", cell: (t) => words(t.industry) },
            { id: "version", header: "Version", cell: (t) => t.version },
            { id: "status", header: "Status", cell: status },
          ]}
          rowActions={(t) => (
            <RowMenu
              label={t.name}
              actions={[
                isAdmin && { label: "Edit", icon: Pencil, onSelect: () => openEditor(t.code) },
                isAdmin && { label: "Name and details", icon: Settings2, onSelect: () => setEditing({ code: t.code, name: t.name, description: t.description ?? "", industry: t.industry }) },
                { label: "Download", icon: Download, onSelect: () => download.mutate(t.code) },
                isAdmin && t.status !== "archived" && (!t.isActive || t.hasUnpublishedChanges) && { label: t.status === "published" ? "Publish changes" : "Publish", icon: Upload, separated: true, disabled: publish.isPending, onSelect: () => publish.mutate(t.code) },
                isAdmin && t.status === "published" && { label: "Archive", icon: Archive, separated: true, onSelect: () => setArchived.mutate({ code: t.code, archived: true }) },
                isAdmin && t.status === "archived" && { label: "Move to drafts", icon: ArchiveRestore, separated: true, onSelect: () => setArchived.mutate({ code: t.code, archived: false }) },
                isAdmin && t.status !== "published" && { label: "Delete", icon: Trash2, destructive: true, onSelect: () => setDeleting({ code: t.code, name: t.name }) },
              ]}
            />
          )}
          card={(t) => ({ title: t.name, badge: status(t), lines: [formatThemeId(t.themeNumber), `${words(t.industry)}, version ${t.version}`, t.description] })}
        />
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New theme</DialogTitle>
            <DialogDescription>It starts as a draft, hidden from stores until you publish it.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1">
              <Label htmlFor="theme-name">Name</Label>
              <Input id="theme-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="theme-industry">Best for</Label>
              <SimpleSelect
                id="theme-industry"
                value={industry}
                onChange={setIndustry}
                options={INDUSTRIES.map((i) => ({
                  value: i,
                  label: (i[0]?.toUpperCase() ?? "") + i.slice(1),
                }))}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="theme-desc">Short description (shown to stores)</Label>
              <Input id="theme-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="theme-clone">Start from</Label>
              <SimpleSelect
                id="theme-clone"
                value={cloneFrom}
                onChange={setCloneFrom}
                options={[
                  { value: "", label: "Starter layout (all pages)" },
                  ...(templates ?? []).map((t) => ({
                    value: t.code,
                    label: `Copy of ${t.name}`,
                  })),
                ]}
              />
            </div>
          </div>
          <DialogFooter>
            <DialogClose render={<Button size="sm" variant="outline" className="bg-card" />}>Cancel</DialogClose>
            <Button size="sm" loading={create.isPending} disabled={!name.trim()} onClick={() => create.mutate()}>
              Create and open editor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.name ?? "theme"}?`}
        description="Its layouts and draft are removed and cannot be recovered. Stores that already use it keep their own copy, but can no longer pick it."
        confirmLabel="Delete theme"
        destructive
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.code)}
      />

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Theme details</DialogTitle>
            <DialogDescription>How the theme appears in each store's theme library.</DialogDescription>
          </DialogHeader>
          {editing ? (
            <div className="grid gap-3">
              <div className="grid gap-1">
                <Label htmlFor="edit-name">Name</Label>
                <Input id="edit-name" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="edit-industry">Best for</Label>
                <SimpleSelect
                  id="edit-industry"
                  value={editing.industry}
                  onChange={(val) => setEditing({ ...editing, industry: val })}
                  options={[...new Set([...INDUSTRIES, editing.industry])].map((i) => ({
                    value: i,
                    label: (i[0]?.toUpperCase() ?? "") + i.slice(1),
                  }))}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="edit-desc">Short description</Label>
                <Input id="edit-desc" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} maxLength={500} />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button size="sm" variant="outline" className="bg-card" />}>Cancel</DialogClose>
            <Button size="sm" loading={saveDetails.isPending} disabled={!editing?.name.trim()} onClick={() => editing && saveDetails.mutate(editing)}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
