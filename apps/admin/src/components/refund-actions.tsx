import { useAccess } from "../lib/use-can.ts";
import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { formatMoney } from "@bs/contracts/money";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, FieldLabel, Input, SimpleSelect, toast } from "@bs/ui";
import { errorMessage } from "../lib/errors.ts";
import { orpc } from "../lib/orpc.ts";

export const REFUND_STATUS_LABELS: Record<string, string> = { pending: "Pending", processing: "Processing", succeeded: "Succeeded", failed: "Failed", cancelled: "Cancelled" };

const PAY_METHODS = [
  { value: "upi", label: "UPI" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "other", label: "Other" },
] as const;
type PayMethod = (typeof PAY_METHODS)[number]["value"];

export interface RefundSummary {
  id: string;
  orderNumber: string;
  amount: number;
  currency: string;
  status: string;
  canSendToGateway?: boolean;
  providerRefundId?: string | null;
  awaitingApproval?: boolean;
  canApprove?: boolean;
}

type Step = "approve" | "pay" | "cancel" | "send" | "succeeded" | "failed";

const localToday = () => new Date().toLocaleDateString("en-CA");

/** What staff can do with an open refund (ADR-055). Each action asks for confirmation first. */
export function RefundActions({ refund }: { refund: RefundSummary }) {
  const { can } = useAccess();
  const queryClient = useQueryClient();
  const id = useId();
  const [step, setStep] = useState<Step | null>(null);
  const [method, setMethod] = useState<PayMethod>("upi");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(localToday);

  const done = (message: string) => () => {
    toast.success(message);
    setStep(null);
    void queryClient.invalidateQueries({ queryKey: orpc.admin.refunds.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.key() });
  };
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const pay = useMutation(orpc.admin.refunds.markPaid.mutationOptions({ onSuccess: done("Refund marked as paid."), onError }));
  const resolve = useMutation(orpc.admin.refunds.resolve.mutationOptions({ onSuccess: done("Refund updated."), onError }));
  const cancel = useMutation(orpc.admin.refunds.cancel.mutationOptions({ onSuccess: done("Refund cancelled."), onError }));
  const send = useMutation(orpc.admin.refunds.send.mutationOptions({ onSuccess: done("Sent to the payment gateway."), onError }));
  const check = useMutation(orpc.admin.refunds.check.mutationOptions({ onSuccess: (r) => done(`Status: ${REFUND_STATUS_LABELS[r.status] ?? r.status}`)(), onError }));
  const approve = useMutation(orpc.admin.refunds.approve.mutationOptions({ onSuccess: done("Refund approved."), onError }));
  const busy = approve.isPending || pay.isPending || resolve.isPending || cancel.isPending || send.isPending;

  if (!can("orders.refund") || (refund.status !== "pending" && refund.status !== "processing")) return null;
  const amount = formatMoney(refund.amount, refund.currency, { alwaysShowFraction: true });
  const blocked = refund.awaitingApproval && !refund.canApprove;
  const copy: Record<Step, { title: string; description: string; confirm: string }> = {
    approve: { title: `Approve the ${amount} refund?`, description: `Order ${refund.orderNumber}. No money moves yet. Staff with refund access can then pay it out.`, confirm: "Approve refund" },
    pay: { title: `Mark ${amount} as paid`, description: `Order ${refund.orderNumber}. Confirm only after you have sent the money. The customer is told, and this cannot be undone.`, confirm: "Mark as paid" },
    send: { title: `Send ${amount} back through the gateway?`, description: `Order ${refund.orderNumber}. The money goes to the original payment method and cannot be pulled back.`, confirm: "Send refund" },
    cancel: { title: `Cancel the ${amount} refund?`, description: `Order ${refund.orderNumber}. No money is moved. You can start a new refund later.`, confirm: "Cancel refund" },
    succeeded: { title: `Did ${amount} reach the customer?`, description: `Check the payment gateway's dashboard first. Marking it succeeded updates order ${refund.orderNumber} and cannot be undone.`, confirm: "Mark as succeeded" },
    failed: { title: `Mark the ${amount} refund as failed?`, description: `Check the payment gateway's dashboard first. If the money was in fact sent, a new refund would pay order ${refund.orderNumber} twice.`, confirm: "Mark as failed" },
  };

  const submit = () => {
    if (step === "pay") pay.mutate({ id: refund.id, method, paidOn, ...(reference.trim() ? { reference: reference.trim() } : {}) });
    else if (step === "cancel") cancel.mutate({ id: refund.id });
    else if (step === "approve") approve.mutate({ id: refund.id });
    else if (step === "send") send.mutate({ id: refund.id });
    else if (step) resolve.mutate({ id: refund.id, outcome: step });
  };

  return (
    // Clicks stay here: rows around this open the order.
    <div className="flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
      {refund.status === "pending" ? (
        <>
          {blocked ? <span className="text-muted-foreground self-center text-sm">Waiting for admin approval</span> : null}
          {refund.awaitingApproval && refund.canApprove ? <Button size="sm" variant="outline" onClick={() => setStep("approve")}>Approve</Button> : null}
          {!blocked && refund.canSendToGateway ? <Button size="sm" onClick={() => setStep("send")}>Send through gateway</Button> : null}
          {!blocked ? <Button size="sm" variant={refund.canSendToGateway ? "outline" : "default"} onClick={() => setStep("pay")}>Mark as paid</Button> : null}
          <Button size="sm" variant="outline" onClick={() => setStep("cancel")}>Cancel refund</Button>
        </>
      ) : (
        <>
          <Button size="sm" disabled={check.isPending} onClick={() => check.mutate({ id: refund.id })}>{check.isPending ? "Checking..." : "Check status"}</Button>
          <Button size="sm" variant="outline" onClick={() => setStep("succeeded")}>Succeeded</Button>
          <Button size="sm" variant="outline" onClick={() => setStep("failed")}>Failed</Button>
        </>
      )}
      <Dialog open={step !== null} onOpenChange={(open) => !open && setStep(null)}>
        <DialogContent>
          {step ? (
            <>
              <DialogHeader>
                <DialogTitle>{copy[step].title}</DialogTitle>
                <DialogDescription>{copy[step].description}</DialogDescription>
              </DialogHeader>
              {step === "pay" ? (
                <>
                  <Field>
                    <FieldLabel>How was it paid?</FieldLabel>
                    <SimpleSelect ariaLabel="Payment method" value={method} onChange={(v) => setMethod(v as PayMethod)} options={[...PAY_METHODS]} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${id}-ref`}>Transaction ID (optional)</FieldLabel>
                    <Input id={`${id}-ref`} autoComplete="off" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${id}-date`}>Date paid</FieldLabel>
                    <Input id={`${id}-date`} type="date" max={localToday()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                  </Field>
                </>
              ) : null}
              <DialogFooter>
                <Button variant="outline" onClick={() => setStep(null)}>Go back</Button>
                <Button disabled={busy || (step === "pay" && !paidOn)} onClick={submit}>
                  {busy ? "Saving..." : copy[step].confirm}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
