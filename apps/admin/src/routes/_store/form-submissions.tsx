import { createFileRoute } from "@tanstack/react-router";
import { Archive, ArchiveRestore, Eye, MailOpen, MoreHorizontal, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Input, PageContainer, PageHeader, PageSection, PageSkeleton, ScrollTabs, Sheet, SheetContent, SheetHeader, SheetTitle, SimpleSelect, TableSkeleton, toast } from "@bs/ui";
import { DataTable, type Column } from "../../components/data-table/data-table.tsx";
import { Pagination } from "../../components/data-table/pagination.tsx";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";
import type { client } from "../../lib/orpc.ts";
import { useSearchText } from "../../lib/url-intents.ts";

const fromName = (s: { name: string; email: string }) => s.name || s.email;
type Row = Awaited<ReturnType<typeof client.admin.forms.list>>["items"][number];
type Tab = "inbox" | "archived";

export const Route = createFileRoute("/_store/form-submissions")({
  pendingComponent: () => (
    <PageSkeleton>
      <TableSkeleton rows={8} columns={5} />
    </PageSkeleton>
  ),
  component: FormSubmissionsPage,
});

/** Everything the visitor sent, one labelled row per field. */
function SubmissionDetail({ submission: s }: { submission: Row }) {
  const answered: Array<[string, ReactNode]> | null = s.answers
    ? s.answers.map((a): [string, ReactNode] => [
        a.label,
        a.kind === "email" ? <a key={a.id} className="underline" href={`mailto:${a.value}`}>{a.value}</a> : a.kind === "phone" ? <a key={a.id} className="underline" href={`tel:${a.value}`}>{a.value}</a> : <span key={a.id} className="whitespace-pre-wrap">{a.value}</span>,
      ])
    : null;
  const rows: Array<[string, ReactNode]> = [
    ...(answered ?? [
      ["Name", s.name || "Not asked"] as [string, ReactNode],
      ["Email", <a key="e" className="underline" href={`mailto:${s.email}`}>{s.email}</a>] as [string, ReactNode],
      ["Phone", s.phone ? <a key="p" className="underline" href={`tel:${s.phone}`}>{s.phone}</a> : "Not given"] as [string, ReactNode],
      ...(s.choice ? ([[s.choiceLabel ?? "Choice", s.choice]] as Array<[string, ReactNode]>) : []),
      ["Message", s.message ? <span key="m" className="whitespace-pre-wrap">{s.message}</span> : "No message"] as [string, ReactNode],
    ]),
    ["Form", s.formName],
    ["Received", new Date(s.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })],
    ...(s.recipientEmail ? ([["Also sent to", s.recipientEmail]] as Array<[string, ReactNode]>) : []),
  ];
  return (
    <dl className="grid gap-4 px-4 pb-6 text-sm">
      {rows.map(([label, value], i) => (
        <div key={`${label}-${i}`} className="grid gap-1 border-b border-border pb-3 last:border-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="break-words text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function FormSubmissionsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("inbox");
  const [search, setSearch] = useSearchText();
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [formId, setFormId] = useState("");
  const forms = useQuery(orpc.admin.savedForms.list.queryOptions());
  const [open, setOpen] = useState<Row | null>(null);
  const [toDelete, setToDelete] = useState<Row | null>(null);

  const list = useQuery({
    ...orpc.admin.forms.list.queryOptions({ input: { ...(tab === "archived" ? { status: "archived" as const } : {}), ...(search.trim() ? { search: search.trim() } : {}), ...(formId ? { formId } : {}), limit: size, offset: (page - 1) * size } }),
    placeholderData: keepPreviousData,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: orpc.admin.forms.key() });
  const setStatus = useMutation(orpc.admin.forms.setStatus.mutationOptions({ onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) }));
  const remove = useMutation(
    orpc.admin.forms.delete.mutationOptions({
      onSuccess: () => {
        toast.success("Submission deleted.");
        setToDelete(null);
        refresh();
      },
      onError: (e) => toast.error(errorMessage(e)),
    }),
  );

  const view = (r: Row) => {
    setOpen(r);
    if (r.status === "new") setStatus.mutate({ ids: [r.id], status: "read" });
  };

  const columns: Column<Row>[] = [
    { id: "reference", header: "ID", className: "whitespace-nowrap font-mono text-muted-foreground", cell: (r) => `#${r.reference}` },
    { id: "from", header: "From", cell: (r) => (
      <div className="grid">
        <span className="font-medium text-foreground">{fromName(r)}</span>
        {r.name ? <span className="text-muted-foreground">{r.email}</span> : null}
      </div>
    ) },
    { id: "message", header: "Message", className: "max-w-md text-muted-foreground", cell: (r) => <span className="line-clamp-2">{r.choice ? `[${r.choice}] ` : ""}{r.message ?? "—"}</span> },
    { id: "form", header: "Form", optional: true, className: "text-muted-foreground", cell: (r) => r.formName },
    { id: "date", header: "Received", className: "whitespace-nowrap text-muted-foreground", cell: (r) => new Date(r.createdAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) },
    { id: "status", header: "Status", cell: (r) => (r.status === "new" ? <Badge>New</Badge> : <Badge variant="secondary">{r.status === "read" ? "Read" : "Archived"}</Badge>) },
  ];

  const rowMenu = (r: Row) => (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`Actions for ${fromName(r)}`} />}>
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem onClick={() => view(r)}>
          <Eye /> Open
        </DropdownMenuItem>
        {r.status === "new" ? (
          <DropdownMenuItem onClick={() => setStatus.mutate({ ids: [r.id], status: "read" })}>
            <MailOpen /> Mark as read
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={() => setStatus.mutate({ ids: [r.id], status: r.status === "archived" ? "read" : "archived" })}>
          {r.status === "archived" ? <ArchiveRestore /> : <Archive />} {r.status === "archived" ? "Restore" : "Archive"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => setToDelete(r)}>
          <Trash2 /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <PageContainer size="full">
      <PageHeader title="Form submissions" description={`Messages sent from the contact forms on your store.${list.data?.unread ? ` ${list.data.unread} new.` : ""}`} />
      <ScrollTabs
        value={tab}
        onChange={(v) => {
          setTab(v as Tab);
          setPage(1);
        }}
        tabs={[
          { id: "inbox", label: "Inbox" },
          { id: "archived", label: "Archived" },
        ]}
      />
      <PageSection>
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Search submissions" placeholder="Search ID, name, email or message" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="max-w-sm" />
            {(forms.data?.length ?? 0) > 0 ? (
              <SimpleSelect
                aria-label="Filter by form"
                value={formId || "all"}
                onChange={(v) => { setFormId(v === "all" ? "" : v); setPage(1); }}
                options={[{ value: "all", label: "All forms" }, ...(forms.data ?? []).map((f) => ({ value: f.id, label: f.name }))]}
              />
            ) : null}
          </div>
          <DataTable
            columns={columns}
            rows={list.data?.items ?? []}
            getRowId={(r) => r.id}
            isLoading={list.isLoading}
            isFetching={list.isFetching}
            error={list.isError ? { message: errorMessage(list.error), onRetry: () => void list.refetch() } : null}
            empty={
              <div className="grid justify-items-center gap-1">
                <p className="text-sm font-medium text-foreground">{tab === "archived" ? "Nothing archived" : "No submissions yet"}</p>
                <p className="text-muted-foreground">Create a form under Forms, then add a Form block to a page in the theme builder.</p>
              </div>
            }
            onRowClick={view}
            rowActions={rowMenu}
            renderCard={(r) => (
              <button type="button" className="grid w-full gap-1 p-3 text-left" onClick={() => view(r)}>
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{fromName(r)}</span>
                  {r.status === "new" ? <Badge>New</Badge> : null}
                </span>
                <span className="text-muted-foreground">
                  <span className="font-mono">#{r.reference}</span> · {r.email}
                </span>
                <span className="line-clamp-2 text-muted-foreground">{r.message ?? ""}</span>
              </button>
            )}
          />
          <Pagination page={page} pageSize={size} total={list.data?.total ?? 0} disabled={list.isFetching} onPageChange={setPage} onPageSizeChange={(n) => { setSize(n); setPage(1); }} />
        </div>
      </PageSection>

      <Sheet open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="w-[40vw] min-w-[360px] max-w-full overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Submission #{open?.reference}</SheetTitle>
          </SheetHeader>
          {open ? <SubmissionDetail submission={open} /> : null}
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this submission?"
        description="This cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Keep"
        destructive
        onConfirm={() => toDelete && remove.mutate({ ids: [toDelete.id] })}
      />
    </PageContainer>
  );
}
export default FormSubmissionsPage;
