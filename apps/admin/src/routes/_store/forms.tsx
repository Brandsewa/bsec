import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Copy, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Field, FieldDescription, FieldLabel, Input, PageContainer, PageHeader, PageSection, PageSkeleton, SimpleSelect, TableSkeleton, toast } from "@bs/ui";
import { DataTable, type Column } from "../../components/data-table/data-table.tsx";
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

function FormsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canWrite = useAccess().can("content.write");
  const list = useQuery(orpc.admin.savedForms.list.queryOptions());
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<keyof typeof KIND_LABEL>("contact");
  const [toDelete, setToDelete] = useState<Row | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: orpc.admin.savedForms.key() });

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
  const remove = useMutation(
    orpc.admin.savedForms.delete.mutationOptions({
      onSuccess: () => {
        toast.success("Form deleted. Its submissions are kept.");
        setToDelete(null);
        refresh();
      },
      onError: (e) => toast.error(errorMessage(e)),
    }),
  );

  const columns: Column<Row>[] = [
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
    { id: "status", header: "Status", cell: (r) => (r.status === "active" ? <Badge>On</Badge> : <Badge variant="secondary">Off</Badge>) },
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
        {canWrite ? (
          <DropdownMenuItem variant="destructive" onClick={() => setToDelete(r)}>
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
      <PageSection>
        <DataTable
          columns={columns}
          rows={list.data ?? []}
          getRowId={(r) => r.id}
          isLoading={list.isLoading}
          isFetching={list.isFetching}
          error={list.isError ? { message: errorMessage(list.error), onRetry: () => void list.refetch() } : null}
          empty={
            <div className="grid justify-items-center gap-1">
              <p className="text-sm font-medium text-foreground">No forms yet</p>
              <p className="text-muted-foreground">Create a form, then add a Form block to a page in the theme builder and pick it.</p>
            </div>
          }
          onRowClick={(r) => void navigate({ to: "/forms/$id", params: { id: r.id } })}
          rowActions={rowMenu}
          renderCard={(r) => (
            <Link to="/forms/$id" params={{ id: r.id }} className="grid gap-1 p-3">
              <span className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">{r.name}</span>
                {r.status === "active" ? <Badge>On</Badge> : <Badge variant="secondary">Off</Badge>}
              </span>
              <span className="text-muted-foreground">{KIND_LABEL[r.kind]} · {r.submissions} submissions</span>
            </Link>
          )}
        />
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
        title={`Delete "${toDelete?.name ?? ""}"?`}
        description="Pages that show this form will stop showing it. Submissions already received are kept."
        confirmLabel="Delete"
        cancelLabel="Keep"
        destructive
        onConfirm={() => toDelete && remove.mutate({ id: toDelete.id })}
      />
    </PageContainer>
  );
}
export default FormsPage;
