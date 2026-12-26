import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ImagePlus, Pencil, Plus, Send, Trash2, Undo2 } from "lucide-react";
import { Button, ConfirmDialog, DatePicker, Input, Label, PageContainer, PageHeader, PageSkeleton, ScrollTabs, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SimpleSelect, StatusBadge, Textarea, toast } from "@bs/ui";
import { MediaPickerDialog } from "@bs/content-admin/media/media-picker-dialog.tsx";
import type { MediaItem } from "@bs/contracts";
import { CHANGELOG_AREAS, CHANGELOG_AREA_NAMES, CHANGELOG_LABELS, CHANGELOG_LABEL_NAMES, parseChangelogBody, type ChangelogArea, type ChangelogEntry, type ChangelogLabel } from "@bs/contracts";
import { LoadError } from "../components/page-state.tsx";
import { StaticTable } from "../components/parts.tsx";
import { RowMenu } from "../components/row-menu.tsx";
import { SearchBox } from "../components/search-box.tsx";
import { client } from "../lib/orpc.ts";
import { fmtDate } from "../lib/format.ts";
import { messageOf } from "../lib/errors.ts";
import { useSearchText } from "../lib/url-intents.ts";
import { useHasRole } from "../lib/user-context.tsx";

type State = ChangelogEntry["state"];
const STATE = { draft: ["Draft", "neutral"], scheduled: ["Scheduled", "info"], published: ["Published", "success"] } as const;

/** The product changelog merchants read (ADR-076). Drafts are private; publishing now or on a later date makes them public. */
export function Changelog() {
  const canEdit = useHasRole("platform_admin");
  const query = useQuery({ queryKey: ["platform", "changelog"], queryFn: () => client.changelog.list(), enabled: canEdit });
  const [tab, setTab] = useState<State | "all">("all");
  const [open, setOpen] = useState<ChangelogEntry | "new" | null>(null);
  const [toDelete, setToDelete] = useState<ChangelogEntry | null>(null);
  const [search, setSearch] = useSearchText();

  if (!canEdit)
    return (
      <PageContainer size="full">
        <PageHeader title="Changelog" description="Only platform admins can open the changelog drafts." />
      </PageContainer>
    );
  if (query.isLoading) return <PageSkeleton />;
  const all = query.data ?? [];
  const q = search.trim().toLowerCase();
  const shown = all.filter((e) => (tab === "all" || e.state === tab) && (!q || `${e.title} ${e.summary}`.toLowerCase().includes(q)));
  const run = async (action: () => Promise<unknown>, done: string, fail: string) => {
    try {
      await action();
      toast.success(done);
      await query.refetch();
    } catch (err) {
      toast.error(messageOf(err, fail));
    }
  };

  return (
    <PageContainer size="full">
      <PageHeader
        title="Changelog"
        description="Product updates for merchants. Only published entries appear on the changelog site and in What's new."
        aside={canEdit ? <Button size="sm" onClick={() => setOpen("new")}><Plus aria-hidden /> New entry</Button> : undefined}
      />
      <div className="min-w-0 overflow-x-auto">
        <ScrollTabs
          value={tab}
          onChange={(v) => setTab(v as State | "all")}
          tabs={[{ id: "all", label: "All", count: all.length }, ...(["draft", "scheduled", "published"] as const).map((s) => ({ id: s, label: STATE[s][0], count: all.filter((e) => e.state === s).length }))]}
        />
      </div>
      <SearchBox value={search} onChange={setSearch} label="Search entries" placeholder="Title or summary" />
      {query.error && !query.data ? (
        <LoadError error={query.error} what="the changelog" onRetry={() => void query.refetch()} />
      ) : (
        <div className="min-w-0 overflow-x-auto">
          <StaticTable
          rows={shown}
          getRowId={(e) => e.id}
          onOpen={(e) => setOpen(e)}
          empty={{ title: q ? "No entries match" : "No entries yet", description: "Write an update, save it as a draft, then publish it." }}
          columns={[
            { id: "title", header: "Title", cell: (e) => (<div><div className="font-medium text-foreground">{e.title}</div><div className="max-w-xs truncate text-xs text-muted-foreground">{e.summary}</div></div>) },
            { id: "label", header: "Label", cell: (e) => CHANGELOG_LABEL_NAMES[e.label] },
            { id: "area", header: "Area", cell: (e) => CHANGELOG_AREA_NAMES[e.area] },
            { id: "state", header: "State", cell: (e) => <StatusBadge tone={STATE[e.state][1]} label={STATE[e.state][0]} /> },
            { id: "date", header: "Date", cell: (e) => fmtDate(e.publishedAt) },
          ]}
          card={(e) => ({ title: e.title, badge: <StatusBadge tone={STATE[e.state][1]} label={STATE[e.state][0]} />, lines: [e.summary, `${CHANGELOG_LABEL_NAMES[e.label]} · ${CHANGELOG_AREA_NAMES[e.area]}`, fmtDate(e.publishedAt)] })}
          rowActions={(e) => (
            <RowMenu
              label={e.title}
              actions={[
                { label: canEdit ? "Edit" : "View", icon: Pencil, onSelect: () => setOpen(e) },
                canEdit && e.state === "draft" && { label: "Publish now", icon: Send, onSelect: () => void run(() => client.changelog.publish({ id: e.id }), "Published", "Could not publish") },
                canEdit && e.state !== "draft" && { label: "Move to draft", icon: Undo2, onSelect: () => void run(() => client.changelog.unpublish({ id: e.id }), "Moved to draft", "Could not unpublish") },
                canEdit && { label: "Delete", icon: Trash2, destructive: true, separated: true, onSelect: () => setToDelete(e) },
              ]}
            />
          )}
        />
        </div>
      )}
      {open ? <EntrySheet key={open === "new" ? "new" : open.id} entry={open === "new" ? null : open} canEdit={canEdit} onClose={() => setOpen(null)} onSaved={() => void query.refetch()} /> : null}
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this entry?"
        description={toDelete ? `"${toDelete.title}" is removed for good.` : ""}
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          const e = toDelete;
          setToDelete(null);
          if (e) void run(() => client.changelog.delete({ id: e.id }), "Deleted", "Could not delete");
        }}
      />
    </PageContainer>
  );
}

/** The chosen calendar day and time (HH:MM) in India time (+05:30). */
const indiaIso = (d: Date, time: string) => {
  const [hh = "09", mm = "00"] = time.split(":");
  const datePart = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return new Date(`${datePart}T${hh.padStart(2, "0")}:${mm.padStart(2, "0")}:00+05:30`).toISOString();
};

/** The India date (as the date picker holds it) and time of a saved moment. */
const indiaParts = (iso: string) => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const n = (type: string) => p.find((x) => x.type === type)?.value ?? "00";
  return { date: new Date(Number(n("year")), Number(n("month")) - 1, Number(n("day"))), time: `${n("hour")}:${n("minute")}` };
};

function EntrySheet({ entry, canEdit, onClose, onSaved }: { entry: ChangelogEntry | null; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    title: entry?.title ?? "",
    summary: entry?.summary ?? "",
    body: entry?.body ?? "",
    label: (entry?.label ?? "new") as ChangelogLabel,
    area: (entry?.area ?? "orders") as ChangelogArea,
    tryPath: entry?.tryPath ?? "",
    imageMediaId: entry?.imageMediaId ?? null,
    imageUrl: entry?.imageUrl ?? null,
    imageAlt: entry?.imageAlt ?? "",
  });
  // A scheduled or published entry opens with its own date, so saving it again does not move it.
  const [publishDate, setPublishDate] = useState<Date | undefined>(() => (entry?.publishedAt ? indiaParts(entry.publishedAt).date : undefined));
  const [publishTime, setPublishTime] = useState(() => (entry?.publishedAt ? indiaParts(entry.publishedAt).time : "09:00"));
  const [willSchedule, setWillSchedule] = useState(entry?.state === "scheduled");
  const [preview, setPreview] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const updateSchedule = (d: Date | undefined, t: string) => {
    setPublishDate(d);
    setPublishTime(t);
    setWillSchedule(Boolean(d && Date.parse(indiaIso(d, t)) > Date.now()));
  };
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const input = () => ({
    title: form.title,
    summary: form.summary,
    body: form.body,
    label: form.label,
    area: form.area,
    tryPath: form.tryPath.trim() || null,
    imageMediaId: form.imageMediaId,
    imageAlt: form.imageAlt.trim() || null,
  });

  /** Saves the draft; with `publish`, also publishes it now or on the chosen date (9:00 India time). */
  async function save(publish: boolean) {
    setBusy(true);
    try {
      let id = entry?.id;
      if (id) await client.changelog.update({ id, ...input() });
      else id = (await client.changelog.create(input())).id;
      let publishAtIso: string | undefined;
      if (publish && publishDate) {
        publishAtIso = indiaIso(publishDate, publishTime);
      }
      if (publish) await client.changelog.publish({ id, ...(publishAtIso ? { publishAt: publishAtIso } : {}) });
      const isFuture = Boolean(publishAtIso && Date.parse(publishAtIso) > Date.now());
      toast.success(publish ? (isFuture ? "Scheduled" : "Published") : "Saved");
      onSaved();
      onClose();
    } catch (err) {
      toast.error(messageOf(err, "Could not save the entry"));
      onSaved();
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void save(false);
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{entry ? "Edit entry" : "New entry"}</SheetTitle>
          <SheetDescription>Plain text. Start a heading with "## " and a list item with "- ". Leave a blank line between paragraphs.</SheetDescription>
        </SheetHeader>
        {preview ? (
          <div className="space-y-3 px-4 pb-4">
            <p className="text-xs text-muted-foreground">{CHANGELOG_LABEL_NAMES[form.label]} · {CHANGELOG_AREA_NAMES[form.area]}</p>
            <h2 className="text-2xl font-semibold text-foreground">{form.title || "Untitled"}</h2>
            <p className="text-sm text-muted-foreground">{form.summary}</p>
            {form.imageUrl ? <img src={form.imageUrl} alt={form.imageAlt} className="max-w-full rounded-lg border border-border" /> : null}
            {parseChangelogBody(form.body).map((b, i) =>
              b.type === "heading" ? <h3 key={i} className="text-base font-semibold text-foreground">{b.text}</h3> : b.type === "list" ? <ul key={i} className="list-disc ps-5 text-sm">{b.items.map((x, j) => <li key={j}>{x}</li>)}</ul> : <p key={i} className="text-sm">{b.text}</p>,
            )}
          </div>
        ) : (
          <form id="changelog-entry" onSubmit={submit} className="space-y-4 px-4 pb-4">
            <div className="space-y-1.5"><Label htmlFor="cl-title">Title</Label><Input id="cl-title" required minLength={3} maxLength={120} value={form.title} onChange={(e) => set("title", e.target.value)} disabled={!canEdit} /></div>
            <div className="space-y-1.5"><Label htmlFor="cl-summary">Summary</Label><Textarea id="cl-summary" required minLength={3} maxLength={300} rows={2} value={form.summary} onChange={(e) => set("summary", e.target.value)} disabled={!canEdit} /></div>
            <div className="space-y-1.5"><Label htmlFor="cl-body">Details</Label><Textarea id="cl-body" rows={10} maxLength={10000} value={form.body} onChange={(e) => set("body", e.target.value)} disabled={!canEdit} /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="cl-label">Label</Label><SimpleSelect id="cl-label" value={form.label} onChange={(v) => set("label", v as ChangelogLabel)} options={CHANGELOG_LABELS.map((v) => ({ value: v, label: CHANGELOG_LABEL_NAMES[v] }))} disabled={!canEdit} /></div>
              <div className="space-y-1.5"><Label htmlFor="cl-area">Area</Label><SimpleSelect id="cl-area" value={form.area} onChange={(v) => set("area", v as ChangelogArea)} options={CHANGELOG_AREAS.map((v) => ({ value: v, label: CHANGELOG_AREA_NAMES[v] }))} disabled={!canEdit} /></div>
            </div>
            <div className="space-y-1.5"><Label htmlFor="cl-try">"Try it" admin screen (optional)</Label><Input id="cl-try" placeholder="/orders" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={form.tryPath} onChange={(e) => set("tryPath", e.target.value)} disabled={!canEdit} /></div>
            <div className="space-y-2">
              <Label htmlFor="cl-alt">Picture (optional)</Label>
              <div className="flex items-center gap-3">
                {form.imageUrl ? <img src={form.imageUrl} alt="" className="h-20 w-32 rounded-md border border-border object-cover" /> : null}
                {canEdit ? <Button type="button" size="sm" variant="outline" onClick={() => setPicking(true)}><ImagePlus aria-hidden /> {form.imageUrl ? "Replace" : "Upload or choose"}</Button> : null}
                {canEdit && form.imageMediaId ? <Button type="button" size="sm" variant="ghost" onClick={() => setForm((f) => ({ ...f, imageMediaId: null, imageUrl: null }))}>Remove</Button> : null}
              </div>
              <Input id="cl-alt" maxLength={200} placeholder="What the picture shows" value={form.imageAlt} onChange={(e) => set("imageAlt", e.target.value)} disabled={!canEdit} />
            </div>
            {canEdit ? (
              <div className="space-y-1.5">
                <Label htmlFor="cl-date">Publish on (India time, leave empty to publish now)</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <DatePicker id="cl-date" value={publishDate} onChange={(d) => updateSchedule(d, publishTime)} />
                  {publishDate ? (
                    <Input
                      id="cl-time"
                      type="time"
                      aria-label="Publish time (India time)"
                      className="w-32"
                      value={publishTime}
                      onChange={(e) => updateSchedule(publishDate, e.target.value)}
                    />
                  ) : null}
                </div>
              </div>
            ) : null}
          </form>
        )}
        <div className="flex flex-wrap gap-2 px-4 pb-6">
          {canEdit ? (
            <>
              <Button type="submit" form="changelog-entry" variant="outline" disabled={busy || preview}>{!entry || entry.state === "draft" ? "Save draft" : "Save changes"}</Button>
              <Button type="button" disabled={busy} onClick={() => void save(true)}>{willSchedule ? "Schedule" : "Publish"}</Button>
            </>
          ) : null}
          <Button type="button" variant="ghost" onClick={() => setPreview((p) => !p)}>{preview ? "Back to editing" : "Preview"}</Button>
        </div>
      </SheetContent>
      <MediaPickerDialog
        open={picking}
        onOpenChange={setPicking}
        accept={["image"]}
        multiple={false}
        max={1}
        title="Choose a picture"
        onSelect={(items: MediaItem[]) => {
          setPicking(false);
          const item = items[0];
          if (item?.url) setForm((f) => ({ ...f, imageMediaId: item.id, imageUrl: item.url ?? null }));
        }}
      />
    </Sheet>
  );
}
