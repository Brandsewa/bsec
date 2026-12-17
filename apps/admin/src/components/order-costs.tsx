import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, FieldLabel, Input, SimpleSelect, Textarea, toast } from "@bs/ui";
import { money } from "./order-parts.tsx";
import { errorMessage } from "../lib/errors.ts";
import { client, orpc } from "../lib/orpc.ts";

/** The adjustment types (owner decision 2026-12-17). Each can be money in (add: a claim or refund) or money out (subtract: a cost). Stored positive = cost. */
const TYPES = [
  { value: "shipping", label: "Shipping cost" },
  { value: "damage_claims", label: "Damage and claims" },
  { value: "other", label: "Other" },
] as const;
type AdjustmentType = (typeof TYPES)[number]["value"];

/** Costs recorded as expenses before adjustments existed keep their old names. */
const LEGACY_NAMES: Record<string, string> = { logistics_courier: "Additional shipping cost", packaging: "Packaging and labelling", other: "Other cost" };
const typeLabel = (t: string) => TYPES.find((x) => x.value === t)?.label ?? t;
const legacyName = (category: string, label: string | null) => label || LEGACY_NAMES[category] || category.replace(/_/g, " ");

const useOrderProfit = (orderId: string) => useQuery(orpc.admin.orders.profit.queryOptions({ input: { id: orderId } }));

/** A changed adjustment moves the profit, the order's timeline, analytics and Finance. */
function useRefresh(orderId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.profit.key({ input: { id: orderId } }) });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.get.key({ input: { id: orderId } }) });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.finance.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.analytics.key() });
  };
}

/**
 * The "Adjustment" card: internal add-or-subtract corrections to one order (shipping cost, damage and claims, other), each
 * with remarks. Never shown to the customer or on invoices; they feed the profit card, analytics and the books.
 */
export function OrderAdjustments({ orderId, canEdit }: { orderId: string; canEdit: boolean }) {
  const refresh = useRefresh(orderId);
  const data = useOrderProfit(orderId).data;
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<AdjustmentType>("shipping");
  const [direction, setDirection] = useState<"add" | "subtract">("subtract");
  const [amount, setAmount] = useState("");
  const [remarks, setRemarks] = useState("");
  const [removing, setRemoving] = useState<{ kind: "adjustment" | "legacy"; id: string; name: string } | null>(null);

  const queryClient = useQueryClient();
  const add = useMutation({
    mutationFn: (input: { type: AdjustmentType; direction: "add" | "subtract"; amount: number; remarks: string }) =>
      client.admin.orders.addAdjustment({ id: orderId, ...input, ...(input.remarks ? { remarks: input.remarks } : {}) }),
    onSuccess: (result) => {
      queryClient.setQueryData(orpc.admin.orders.profit.key({ input: { id: orderId } }), result);
      refresh();
      toast.success("Adjustment saved.");
      setOpen(false);
      setAmount("");
      setRemarks("");
    },
    onError: (e: unknown) => toast.error(errorMessage(e)),
  });
  const removeAdjustment = useMutation({
    mutationFn: (adjustmentId: string) => client.admin.orders.removeAdjustment({ id: orderId, adjustmentId }),
    onSuccess: () => {
      toast.success("Adjustment removed.");
      setRemoving(null);
      refresh();
    },
    onError: (e: unknown) => toast.error(errorMessage(e)),
  });
  const removeLegacy = useMutation({
    mutationFn: (id: string) => client.admin.finance.expenses.delete({ id }),
    onSuccess: () => {
      toast.success("Removed.");
      setRemoving(null);
      refresh();
    },
    onError: (e: unknown) => toast.error(errorMessage(e)),
  });
  if (!data) return null;

  const minor = Math.round(Number(amount) * 100);
  const valid = minor > 0 && (type !== "other" || remarks.trim().length > 0);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || add.isPending) return;
    add.mutate({ type, direction, amount: minor, remarks: remarks.trim() });
  }
  const signed = (n: number) => `${n < 0 ? "−" : "+"}${money(Math.abs(n), data.currency)}`;
  const empty = data.adjustments.length === 0 && data.costs.length === 0;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div className="grid gap-1">
          <CardTitle>Adjustment</CardTitle>
          <CardDescription>For your records only. The customer never sees it and it is not on invoices.</CardDescription>
        </div>
        {canEdit ? (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            <Plus className="size-3.5" aria-hidden /> Add adjustment
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-2">
        {data.adjustments.map((a) => (
          <div key={a.id} className="flex items-start justify-between gap-4">
            <span className="min-w-0">
              <span className="block text-foreground">{typeLabel(a.type)}</span>
              {a.remarks ? <span className="block break-words text-xs text-muted-foreground">{a.remarks}</span> : null}
            </span>
            <span className="flex shrink-0 items-center gap-2 text-foreground tabular-nums">
              {canEdit ? (
                <Button variant="ghost" size="icon-sm" className="-my-1.5" aria-label={`Remove ${typeLabel(a.type)} adjustment`} onClick={() => setRemoving({ kind: "adjustment", id: a.id, name: typeLabel(a.type) })}>
                  <X className="size-3.5" />
                </Button>
              ) : null}
              {signed(-a.amount)}
            </span>
          </div>
        ))}
        {data.costs.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-4">
            <span className="min-w-0 truncate text-muted-foreground">{legacyName(c.category, c.label)}</span>
            <span className="flex items-center gap-2 text-foreground tabular-nums">
              {canEdit ? (
                <Button variant="ghost" size="icon-sm" className="-my-1.5" aria-label={`Remove ${legacyName(c.category, c.label)}`} onClick={() => setRemoving({ kind: "legacy", id: c.id, name: legacyName(c.category, c.label) })}>
                  <X className="size-3.5" />
                </Button>
              ) : null}
              −{money(c.amount, data.currency)}
            </span>
          </div>
        ))}
        {empty ? <p className="text-muted-foreground">No adjustments yet.</p> : null}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add adjustment</DialogTitle>
            <DialogDescription>
              Add means money in (a claim or a refund from the courier). Subtract means money out (a cost to you). Example: the courier charged you extra shipping, so subtract that amount under Shipping cost; the courier refunded a damage claim, so add it under Damage and claims.
            </DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={submit}>
            <Field>
              <FieldLabel htmlFor="adj-type">Type</FieldLabel>
              <SimpleSelect id="adj-type" value={type} onChange={(v) => setType(v as AdjustmentType)} options={[...TYPES]} />
            </Field>
            <Field>
              <FieldLabel htmlFor="adj-direction">Add or subtract</FieldLabel>
              <SimpleSelect
                id="adj-direction"
                value={direction}
                onChange={(v) => setDirection(v as "add" | "subtract")}
                options={[
                  { value: "add", label: "Add (money in)" },
                  { value: "subtract", label: "Subtract (cost, money out)" },
                ]}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="adj-amount">Amount ({data.currency})</FieldLabel>
              <Input id="adj-amount" inputMode="decimal" enterKeyHint="next" required value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="adj-remarks">Remarks{type === "other" ? "" : " (optional)"}</FieldLabel>
              <Textarea id="adj-remarks" rows={3} maxLength={500} required={type === "other"} placeholder="What is this adjustment for?" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={!valid || add.isPending}>Save adjustment</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => { if (!o) setRemoving(null); }}
        title="Remove this adjustment?"
        description={`“${removing?.name ?? ""}” is taken off the order's profit and out of the books.`}
        confirmLabel="Remove"
        destructive
        pending={removeAdjustment.isPending || removeLegacy.isPending}
        onConfirm={() => {
          if (!removing) return;
          if (removing.kind === "adjustment") removeAdjustment.mutate(removing.id);
          else removeLegacy.mutate(removing.id);
        }}
      />
    </Card>
  );
}
