import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, Trash2 } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, ConfirmDialog, Field, FieldLabel, Input, SimpleSelect, Skeleton, toast } from "@bs/ui";
import { money } from "./order-parts.tsx";
import { errorMessage } from "../lib/errors.ts";
import { orpc } from "../lib/orpc.ts";

/** The predefined order costs. Each is saved as an expense in its category, so Finance reports pick it up. */
const COST_TYPES = [
  { value: "logistics_courier", label: "Additional shipping cost" },
  { value: "packaging", label: "Packaging and labelling" },
  { value: "other", label: "Other cost" },
] as const;
type CostType = (typeof COST_TYPES)[number]["value"];

const costName = (category: string, label: string | null) => label || (COST_TYPES.find((t) => t.value === category)?.label ?? category.replace(/_/g, " "));

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-foreground tabular-nums">{value}</span>
    </div>
  );
}

export function OrderProfitCard({ orderId, orderDate, canEdit }: { orderId: string; orderDate: string; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const profit = useQuery(orpc.admin.orders.profit.queryOptions({ input: { id: orderId } }));
  const [type, setType] = useState<CostType>("logistics_courier");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.profit.key({ input: { id: orderId } }) });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.finance.key() });
  };
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const add = useMutation(
    orpc.admin.finance.expenses.create.mutationOptions({
      onSuccess: () => {
        toast.success("Cost added to this order and to Expenses.");
        setAmount("");
        setLabel("");
        refresh();
      },
      onError,
    }),
  );
  const remove = useMutation(
    orpc.admin.finance.expenses.delete.mutationOptions({
      onSuccess: () => {
        toast.success("Cost removed.");
        setRemoving(null);
        refresh();
      },
      onError,
    }),
  );

  const data = profit.data;
  const minor = Math.round(Number(amount) * 100);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!data || !(minor > 0) || add.isPending) return;
    add.mutate({
      orderId,
      date: orderDate.slice(0, 10),
      amount: minor,
      currency: data.currency,
      category: type,
      paidFrom: "cash_bank",
      ...(type === "other" && label.trim() ? { payee: label.trim() } : {}),
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          Profit
          {data?.projected ? <Badge variant="secondary">Expected</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {profit.isLoading ? <Skeleton className="h-32 w-full" /> : null}
        {profit.isError ? <p className="text-muted-foreground">{errorMessage(profit.error)}</p> : null}
        {data ? (
          <>
            <div>
              <p className={`text-xl font-semibold tabular-nums ${data.profit < 0 ? "text-destructive" : "text-foreground"}`}>{money(data.profit, data.currency)}</p>
              <p className="text-muted-foreground">{data.marginPercent === null ? "No revenue on this order" : `${data.marginPercent}% margin`}</p>
            </div>
            <div className="grid gap-1.5">
              <Line label="Revenue (excl. tax)" value={money(data.revenue, data.currency)} />
              <Line label="Product cost" value={`−${money(data.productCost, data.currency)}`} />
              <Line label="Order costs" value={`−${money(data.extraCosts, data.currency)}`} />
            </div>
            {data.missingCostItems > 0 ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {data.missingCostItems} item{data.missingCostItems === 1 ? " has" : "s have"} no cost price, so profit looks higher than it is. Add “Cost per item” on the{" "}
                <Link to="/products" className="underline underline-offset-2">product</Link>.
              </p>
            ) : null}
            {data.estimatedCostItems > 0 ? <p className="text-xs text-muted-foreground">Uses today&apos;s cost price for {data.estimatedCostItems} item{data.estimatedCostItems === 1 ? "" : "s"}.</p> : null}

            {data.costs.length > 0 ? (
              <ul className="grid gap-1 border-t border-border pt-3">
                {data.costs.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-foreground">{costName(c.category, c.label)}</span>
                    <span className="flex items-center gap-1 tabular-nums">
                      {money(c.amount, data.currency)}
                      {canEdit ? (
                        <Button variant="ghost" size="icon" aria-label={`Remove ${costName(c.category, c.label)}`} onClick={() => setRemoving({ id: c.id, name: costName(c.category, c.label) })}>
                          <Trash2 className="size-3.5" />
                        </Button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}

            {canEdit ? (
              <form className="grid gap-2 border-t border-border pt-3" onSubmit={submit} aria-label="Add an order cost">
                <Field>
                  <FieldLabel htmlFor="cost-type">Add a cost</FieldLabel>
                  <SimpleSelect id="cost-type" value={type} onChange={(v) => setType(v as CostType)} options={[...COST_TYPES]} />
                </Field>
                {type === "other" ? (
                  <Field>
                    <FieldLabel htmlFor="cost-label">What was it for?</FieldLabel>
                    <Input id="cost-label" maxLength={200} value={label} onChange={(e) => setLabel(e.target.value)} />
                  </Field>
                ) : null}
                <Field>
                  <FieldLabel htmlFor="cost-amount">Amount ({data.currency})</FieldLabel>
                  <div className="flex gap-2">
                    <Input id="cost-amount" inputMode="decimal" enterKeyHint="done" value={amount} onChange={(e) => setAmount(e.target.value)} />
                    <Button type="submit" variant="outline" disabled={!(minor > 0) || add.isPending}>
                      <Plus className="mr-1 size-4" /> Add
                    </Button>
                  </div>
                </Field>
              </form>
            ) : null}
          </>
        ) : null}
      </CardContent>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null); }}
        title="Remove this cost?"
        description={`“${removing?.name ?? ""}” is removed from the order and from Expenses.`}
        confirmLabel="Remove cost"
        destructive
        pending={remove.isPending}
        onConfirm={() => { if (removing) remove.mutate({ id: removing.id }); }}
      />
    </Card>
  );
}
