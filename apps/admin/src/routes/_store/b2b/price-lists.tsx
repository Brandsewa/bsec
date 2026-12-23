import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Plus, Tags, Trash2 } from "lucide-react";
import { Button, ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Field, FieldLabel, PageContainer, PageHeader, PageSection, PageSkeleton, SimpleSelect, TableSkeleton, toast } from "@bs/ui";
import type { B2bPriceList } from "@bs/contracts";
import { DataTable, type Column } from "../../../components/data-table/data-table.tsx";
import { LabeledInput } from "../../../components/b2b/b2b-parts.tsx";
import { useAccess } from "../../../lib/use-can.ts";
import { money } from "../../../components/order-parts.tsx";
import { useStoreCurrency } from "../../../lib/use-store-currency.ts";
import { B2bPlanNotice, useB2bPlanIncluded } from "../../../components/b2b/plan-notice.tsx";
import { errorMessage } from "../../../lib/errors.ts";
import { client, orpc } from "../../../lib/orpc.ts";

export const Route = createFileRoute("/_store/b2b/price-lists")({
  pendingComponent: () => (
    <PageSkeleton>
      <TableSkeleton rows={4} columns={4} />
    </PageSkeleton>
  ),
  component: PriceListsPage,
});

const NONE = "none";
const describe = (bps: number, base: string) => (bps === 0 ? `Same as ${base}` : `${Math.abs(bps) / 100}% ${bps < 0 ? "lower" : "higher"} than ${base}`);

function PriceListsPage() {
  const { can } = useAccess();
  const included = useB2bPlanIncluded();
  const queryClient = useQueryClient();
  const query = useQuery(orpc.admin.b2b.priceLists.list.queryOptions({}));
  const navigate = useNavigate();
  const currency = useStoreCurrency();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [base, setBase] = useState(NONE);
  const [deleting, setDeleting] = useState<B2bPriceList | null>(null);

  const refresh = (message: string) => {
    toast.success(message);
    void queryClient.invalidateQueries({ queryKey: orpc.admin.b2b.key() });
  };
  const create = useMutation({
    mutationFn: () => client.admin.b2b.priceLists.save({ name, basePriceListId: base === NONE ? null : base, adjustmentBps: 0 }),
    onSuccess: () => {
      setName("");
      setBase(NONE);
      setAdding(false);
      refresh("Price list added");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => client.admin.b2b.priceLists.delete({ id }),
    onSuccess: () => {
      setDeleting(null);
      refresh("Price list deleted");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (query.isLoading) return <PageSkeleton />;
  if (query.isError || !query.data) {
    return (
      <PageContainer>
        <EmptyState icon={AlertTriangle} title="Could not load price lists" description={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>Try again</Button>} />
      </PageContainer>
    );
  }
  const lists = query.data;
  const rule = (l: B2bPriceList) =>
    l.method === "margin_mrp" ? `${Math.abs(l.adjustmentBps) / 100}% margin off MRP` : describe(l.adjustmentBps, lists.find((b) => b.id === l.basePriceListId)?.name ?? "product prices");
  const columns: Column<B2bPriceList>[] = [
    { id: "code", header: "Price list ID", className: "whitespace-nowrap", cell: (l) => <span className="font-mono">{l.code}</span> },
    { id: "name", header: "Name", cell: (l) => <span className="block max-w-64 truncate font-medium" title={l.name}>{l.name}</span> },
    { id: "rule", header: "Price rule", cell: (l) => rule(l) },
    { id: "minimum", header: "Minimum order", className: "text-right whitespace-nowrap", cell: (l) => (l.minOrderValue ? money(l.minOrderValue, currency) : <span className="text-muted-foreground">None</span>) },
    { id: "items", header: "Item rules", className: "text-right", cell: (l) => l.overrides },
    { id: "companies", header: "Companies", className: "text-right", cell: (l) => l.companies },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Price lists"
        description="What each kind of trade buyer pays. Assign one to each company."
        aside={
          included && can("products.write") ? (
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus aria-hidden /> Add price list
            </Button>
          ) : undefined
        }
      />
      <PageSection>
        <B2bPlanNotice />
        <DataTable
          columns={columns}
          rows={lists}
          getRowId={(l) => l.id}
          {...(can("products.write")
            ? {
                rowActions: (l: B2bPriceList) => (
                  <Button size="icon-sm" variant="ghost" aria-label={`Delete ${l.name}`} onClick={() => setDeleting(l)}>
                    <Trash2 aria-hidden />
                  </Button>
                ),
              }
            : {})}
          onRowClick={(l) => void navigate({ to: "/b2b/price-lists/$id", params: { id: l.id } })}
          empty={<EmptyState icon={Tags} title="No price lists" description="Add a list and give it to a company." />}
        />
      </PageSection>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add price list</DialogTitle>
            <DialogDescription>Start from product prices, or from another list and change a percentage.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <LabeledInput label="Name" required autoFocus value={name} onChange={setName} />
            <Field>
              <FieldLabel htmlFor="b2b-base">Based on</FieldLabel>
              <SimpleSelect id="b2b-base" value={base} onChange={setBase} options={[{ value: NONE, label: "Product prices" }, ...lists.map((l) => ({ value: l.id, label: l.name }))]} />
            </Field>
            <DialogFooter>
              <Button type="submit" size="sm" disabled={create.isPending}>Add list</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name ?? "this list"}?`}
        description="Its item prices are removed. A list that companies use cannot be deleted."
        confirmLabel="Delete"
        destructive
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </PageContainer>
  );
}
