import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, FieldLabel, Input, SimpleSelect, toast } from "@bs/ui";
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

const useOrderProfit = (orderId: string) => useQuery(orpc.admin.orders.profit.queryOptions({ input: { id: orderId } }));

/** A changed cost moves the profit, the order's timeline and Finance. */
function useRefreshCosts(orderId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.profit.key({ input: { id: orderId } }) });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.get.key({ input: { id: orderId } }) });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.finance.key() });
  };
}

/** "Add cost" button of the Additional costs card, with its pop-up. */
function OrderCostButton({ orderId, orderDate }: { orderId: string; orderDate: string }) {
  const refresh = useRefreshCosts(orderId);
  const currency = useOrderProfit(orderId).data?.currency;
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<CostType>("logistics_courier");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const add = useMutation(
    orpc.admin.finance.expenses.create.mutationOptions({
      onSuccess: () => {
        toast.success("Cost added to this order and to Expenses.");
        setAmount("");
        setLabel("");
        setOpen(false);
        refresh();
      },
      onError: (e: unknown) => toast.error(errorMessage(e)),
    }),
  );
  const minor = Math.round(Number(amount) * 100);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!currency || !(minor > 0) || add.isPending) return;
    add.mutate({
      orderId,
      date: orderDate.slice(0, 10),
      amount: minor,
      currency,
      category: type,
      paidFrom: "cash_bank",
      ...(type === "other" && label.trim() ? { payee: label.trim() } : {}),
    });
  }

  return (
    <>
      <Button variant="outline" size="sm" disabled={!currency} onClick={() => setOpen(true)}>
        <Plus className="size-3.5" aria-hidden /> Add cost
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add an additional cost</DialogTitle>
            <DialogDescription>What this order cost you. The customer is not charged. It is also recorded in Expenses.</DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={submit}>
            <Field>
              <FieldLabel htmlFor="cost-type">Cost type</FieldLabel>
              <SimpleSelect id="cost-type" value={type} onChange={(v) => setType(v as CostType)} options={[...COST_TYPES]} />
            </Field>
            {type === "other" ? (
              <Field>
                <FieldLabel htmlFor="cost-label">What was it for?</FieldLabel>
                <Input id="cost-label" maxLength={200} value={label} onChange={(e) => setLabel(e.target.value)} />
              </Field>
            ) : null}
            <Field>
              <FieldLabel htmlFor="cost-amount">Amount ({currency})</FieldLabel>
              <Input id="cost-amount" inputMode="decimal" enterKeyHint="done" required value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={!(minor > 0) || add.isPending}>Add cost</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The "Additional costs" card, laid out like the Summary card. */
export function OrderAdditionalCosts({ orderId, orderDate, canEdit }: { orderId: string; orderDate: string; canEdit: boolean }) {
  const refresh = useRefreshCosts(orderId);
  const data = useOrderProfit(orderId).data;
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const remove = useMutation(
    orpc.admin.finance.expenses.delete.mutationOptions({
      onSuccess: () => {
        toast.success("Cost removed.");
        setRemoving(null);
        refresh();
      },
      onError: (e: unknown) => toast.error(errorMessage(e)),
    }),
  );
  if (!data) return null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div className="grid gap-1">
          <CardTitle>Additional costs</CardTitle>
          <CardDescription>Your expense, not charged to the customer.</CardDescription>
        </div>
        {canEdit ? <OrderCostButton orderId={orderId} orderDate={orderDate} /> : null}
      </CardHeader>
      <CardContent className="grid gap-2">
        {data.costs.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-4">
            <span className="min-w-0 truncate text-muted-foreground">{costName(c.category, c.label)}</span>
            <span className="flex items-center gap-2 text-foreground tabular-nums">
              {canEdit ? (
                // Negative margin: the button must not make its row taller than the Summary rows.
                <Button variant="ghost" size="icon-sm" className="-my-1.5" aria-label={`Remove ${costName(c.category, c.label)}`} onClick={() => setRemoving({ id: c.id, name: costName(c.category, c.label) })}>
                  <X className="size-3.5" />
                </Button>
              ) : null}
              {money(c.amount, data.currency)}
            </span>
          </div>
        ))}
        {data.costs.length === 0 ? (
          <p className="text-muted-foreground">No additional costs yet.</p>
        ) : (
          <div className="flex items-center justify-between gap-4 border-t border-border pt-2">
            <span className="text-muted-foreground">Total</span>
            <span className="text-sm font-semibold text-foreground tabular-nums">{money(data.extraCosts, data.currency)}</span>
          </div>
        )}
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
