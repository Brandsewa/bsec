import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { Button, ConfirmDialog, EmptyState, Field, FieldLabel, PageContainer, PageHeader, PageSection, PageSkeleton, SectionCard, SimpleSelect, TableSkeleton, toast } from "@bs/ui";
import type { B2bPriceList } from "@bs/contracts";
import { LabeledInput } from "../../../components/b2b/b2b-parts.tsx";
import { useAccess } from "../../../lib/use-can.ts";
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
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function PriceListsPage() {
  const { can } = useAccess();
  const included = useB2bPlanIncluded();
  const queryClient = useQueryClient();
  const query = useQuery(orpc.admin.b2b.priceLists.list.queryOptions({}));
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

  return (
    <PageContainer>
      <PageHeader title="Price lists" description="What each kind of trade buyer pays. Assign one to each company." />
      <PageSection>
        <B2bPlanNotice />
        <SectionCard title="Your lists">
          <ul className="divide-y divide-border/60">
            {lists.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div>
                  <Link to="/b2b/price-lists/$id" params={{ id: l.id }} className="font-medium underline">{l.name}</Link>
                  <p className="text-muted-foreground">
                    {l.method === "margin_mrp" ? `${Math.abs(l.adjustmentBps) / 100}% margin off MRP` : describe(l.adjustmentBps, lists.find((b) => b.id === l.basePriceListId)?.name ?? "product prices")} · {count(l.overrides, "item rule", "item rules")} · {count(l.companies, "company", "companies")}
                  </p>
                </div>
                {can("products.write") ? <Button size="sm" variant="ghost" onClick={() => setDeleting(l)}>Delete</Button> : null}
              </li>
            ))}
          </ul>
        </SectionCard>

        {included && can("products.write") ? (
          <SectionCard title="Add a custom list" description="Start from product prices, or from another list and change a percentage.">
            <form
              className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                create.mutate();
              }}
            >
              <LabeledInput label="Name" required value={name} onChange={setName} />
              <Field>
                <FieldLabel htmlFor="b2b-base">Based on</FieldLabel>
                <SimpleSelect id="b2b-base" value={base} onChange={setBase} options={[{ value: NONE, label: "Product prices" }, ...lists.map((l) => ({ value: l.id, label: l.name }))]} />
              </Field>
              <Button type="submit" className="self-end" disabled={create.isPending}>Add list</Button>
            </form>
          </SectionCard>
        ) : null}
      </PageSection>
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
