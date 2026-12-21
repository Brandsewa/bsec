import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Archive, ArchiveRestore, Copy, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Checkbox, ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Field, FieldDescription, FieldLabel, Input, PageContainer, PageHeader, PageSection, PageSkeleton, ScrollTabs, SimpleSelect, TableSkeleton, toast } from "@bs/ui";
import { DataTable, type Column } from "../../components/data-table/data-table.tsx";
import { BulkBar } from "../../components/data-table/toolbar-parts.tsx";
import { useTableSelection } from "../../components/data-table/use-table-selection.ts";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";
import type { client } from "../../lib/orpc.ts";
import { useAccess } from "../../lib/use-can.ts";

type Row = Awaited<ReturnType<typeof client.admin.savedForms.list>>[number];

export const KIND_LABEL = { contact: "Contact form", subscribe: "Newsletter signup", lead: "Lead form (free download)" } as const;
const KIND_HELP = {
  contact: "Name, email and a message. Good for enquiries and support.",
  subscribe: "Just an email, added to your newsletter list with consent. Good for the footer and blog.",
  lead: "Name, email and phone, then a free download. Good for guides, price lists and catalogues.",
} as const;

export const Route = createFileRoute("/_store/forms")({
  pendingComponent: () => (
    <PageSkeleton>
      <TableSkeleton rows={6} columns={4} />
    </PageSkeleton>
  ),
  component: FormsPage,
});

function StatusBadge({ row }: { row: Row }) {
  if (row.status === "archived") return <Badge variant="outline">Archived</Badge>;
  return row.status === "active" ? <Badge>On</Badge> : <Badge variant="secondary">Off</Badge>;
}

function FormsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canWrite = useAccess().can("content.write");
  const list = useQuery(orpc.admin.savedForms.list.queryOptions());
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<keyof typeof KIND_LABEL>("contact");
  const [tab, setTab] = useState<"all" | "archived">("all");
  const [toDelete, setToDelete] = useState<Row[] | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: orpc.admin.savedForms.key() });

  const all = list.data ?? [];
  const rows = all.filter((r) => (tab === "archived" ? r.status === "archived" : r.status !== "archived"));
  const archivedCount = all.filter((r) => r.status === "archived").length;
  const sel = useTableSelection({ rows, getId: (r: Row) => r.id, total: rows.length, resetKey: tab });

  const create = useMutation(
    orpc.admin.savedForms.create.mutationOptions({
      onSuccess: (r) => {
        refresh();
        setCreating(false);
        setName("");
        void navigate({ to: "/forms/$id", params: { id: r.id } });
      },
      onError: (e) => toast.error(errorMessage(e)),
    }),
  );
  const duplicate = useMutation(
    orpc.admin.savedForms.duplicate.mutationOptions({
      onSuccess: (r) => {
        toast.success("Form copied. The copy is switched off until you turn it on.");
        refresh();
        void navigate({ to: "/forms/$id", params: { id: r.id } });
      },
      onError: (e) => toast.error(errorMessage(e)),
    }),
  );
  const setArchived = useMutation(
    orpc.admin.savedForms.setArchived.mutationOptions({
      onSuccess: (r, v) => {
        toast.success(v.archived ? `${r.count} ${r.count === 1 ? "form" : "forms"} archived.` : `${r.count} ${r.count === 1 ? "form" : "forms"} restored. Switch them on when you are ready.`);
        sel.clear();
        refresh();
      },
      onError: (e) => toast.error(errorMessage(e)),
    }),
  );
  const remove = useMutation(
    orpc.admin.savedForms.delete.mutationOptions({
      onSuccess: (r) => {
        toast.success(`${r.count} ${r.count === 1 ? "form" : "forms"} deleted. Submissions are kept.`);
        setToDelete(null);
        sel.clear();
        refresh();
      },
      onError: (e) => toast.error(errorMessage(e)),
    }),
  );
  const busy = setArchived.isPending || remove.isPending;

  const columns: Column<Row>[] = [
    { id: "reference", header: "ID", className: "whitespace-nowrap font-mono text-xs text-muted-foreground", cell: (r) => r.reference },
    {
      id: "name",
      header: "Form",
      cell: (r) => (
        <div className="grid">
          <Link to="/forms/$id" params={{ id: r.id }} className="font-medium text-foreground hover:underline">{r.name}</Link>
          <span className="font-mono text-xs text-muted-foreground">{r.handle}</span>
        </div>
      ),
    },
    { id: "kind", header: "Type", className: "text-muted-foreground", cell: (r) => KIND_LABEL[r.kind] },
    { id: "submissions", header: "Submissions", className: "tabular-nums", cell: (r) => r.submissions },
    { id: "status", header: "Status", cell: (r) => <StatusBadge row={r} /> },
  ];

  const rowMenu = (r: Row) => (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`Actions for ${r.name}`} />}>
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem onClick={() => void navigate({ to: "/forms/$id", params: { id: r.id } })}>
          <Pencil /> Edit
        </DropdownMenuItem>
        {canWrite ? (
          <DropdownMenuItem onClick={() => duplicate.mutate({ id: r.id })}>
            <Copy /> Duplicate
          </DropdownMenuItem>
        ) : null}
        {canWrite ? <DropdownMenuSeparator /> : null}
        {canWrite && r.status !== "archived" ? (
          <DropdownMenuItem onClick={() => setArchived.mutate({ ids: [r.id], archived: true })}>
            <Archive /> Archive
          </DropdownMenuItem>
        ) : null}
        {canWrite && r.status === "archived" ? (
          <DropdownMenuItem onClick={() => setArchived.mutate({ ids: [r.id], archived: false })}>
            <ArchiveRestore /> Restore
          </DropdownMenuItem>
        ) : null}
        {canWrite && r.status === "archived" ? (
          <DropdownMenuItem variant="destructive" onClick={() => setToDelete([r])}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <PageContainer size="full">
      <PageHeader
        title="Forms"
        description="Create a form once, then pick it in the theme builder on any page: contact forms, newsletter signups and lead forms with a free download."
        aside={
          canWrite ? (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              Create form
            </Button>
          ) : null
        }
      />
      <ScrollTabs
        value={tab}
        onChange={(v) => setTab(v as "all" | "archived")}
        tabs={[
          { id: "all", label: "All forms", count: all.length - archivedCount },
          { id: "archived", label: "Archived", count: archivedCount },
        ]}
      />
      <PageSection>
        <div className="grid gap-3">
        <BulkBar count={sel.count} noun="form" total={rows.length} allResults={sel.allResults} pageFullySelected={sel.pageFullySelected} onSelectAllResults={sel.selectAllResults} onClear={sel.clear}>
          {canWrite && tab === "all" ? (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setArchived.mutate({ ids: sel.allResults ? rows.map((r) => r.id) : sel.picked.map((r) => r.id), archived: true })}>
              <Archive className="mr-1.5" /> Archive
            </Button>
          ) : null}
          {canWrite && tab === "archived" ? (
            <>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => setArchived.mutate({ ids: sel.allResults ? rows.map((r) => r.id) : sel.picked.map((r) => r.id), archived: false })}>
                <ArchiveRestore className="mr-1.5" /> Restore
              </Button>
              <Button variant="destructive" size="sm" disabled={busy} onClick={() => setToDelete(sel.allResults ? rows : sel.picked)}>
                <Trash2 className="mr-1.5" /> Delete
              </Button>
            </>
          ) : null}
        </BulkBar>
        <DataTable
          columns={columns}
          rows={rows}
          selectedIds={sel.selectedIds}
          onToggleRow={sel.toggleRow}
          onTogglePage={sel.togglePage}
          getRowId={(r) => r.id}
          isLoading={list.isLoading}
          isFetching={list.isFetching}
          error={list.isError ? { message: errorMessage(list.error), onRetry: () => void list.refetch() } : null}
          empty={
            <div className="grid justify-items-center gap-1">
              <p className="text-sm font-medium text-foreground">{tab === "archived" ? "Nothing archived" : "No forms yet"}</p>
              <p className="text-muted-foreground">{tab === "archived" ? "Archived forms wait here until you restore or delete them." : "Create a form, then add a Form block to a page in the theme builder and pick it."}</p>
            </div>
          }
          onRowClick={(r) => void navigate({ to: "/forms/$id", params: { id: r.id } })}
          rowActions={rowMenu}
          renderCard={(r, ctx) => (
            <div className="flex items-start gap-3 p-3">
              <div className="pt-0.5">
                <Checkbox aria-label={`Select ${r.name}`} checked={ctx.selected} onCheckedChange={() => ctx.toggle()} />
              </div>
              <Link to="/forms/$id" params={{ id: r.id }} className="grid min-w-0 flex-1 gap-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{r.name}</span>
                  <StatusBadge row={r} />
                </span>
                <span className="text-muted-foreground"><span className="font-mono">{r.reference}</span> · {KIND_LABEL[r.kind]} · {r.submissions} submissions</span>
              </Link>
              {rowMenu(r)}
            </div>
          )}
        />
        </div>
      </PageSection>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-md">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) create.mutate({ name: name.trim(), kind });
            }}
          >
            <DialogHeader>
              <DialogTitle>Create a form</DialogTitle>
              <DialogDescription>Pick the type to start with sensible settings. You can change everything afterwards.</DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="new-form-name">Name</FieldLabel>
              <Input id="new-form-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Footer newsletter" autoFocus />
              <FieldDescription>Only you see this. It labels the submissions in your inbox.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="new-form-kind">Type</FieldLabel>
              <SimpleSelect id="new-form-kind" value={kind} onChange={(v) => setKind(v as keyof typeof KIND_LABEL)} options={(Object.keys(KIND_LABEL) as Array<keyof typeof KIND_LABEL>).map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
              <FieldDescription>{KIND_HELP[kind]}</FieldDescription>
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
              <Button type="submit" disabled={!name.trim() || create.isPending}>Create</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={toDelete && toDelete.length > 1 ? `Delete ${toDelete.length} forms?` : `Delete "${toDelete?.[0]?.name ?? ""}"?`}
        description="This cannot be undone. Submissions already received are kept."
        confirmLabel="Delete"
        cancelLabel="Keep"
        destructive
        onConfirm={() => toDelete && remove.mutate({ ids: toDelete.map((r) => r.id) })}
      />
    </PageContainer>
  );
}
export default FormsPage;
