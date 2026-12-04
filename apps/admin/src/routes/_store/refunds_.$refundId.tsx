import { createFileRoute, Link } from "@tanstack/react-router";
import { useId, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney } from "@bs/contracts/money";
import { Alert, Badge, Button, Card, CardContent, CardHeader, CardTitle, ConfirmDialog, Field, FieldLabel, Input, PageContainer, PageHeader, PageSkeleton, toast } from "@bs/ui";
import { REFUND_STATUS_LABELS, RefundActions } from "../../components/refund-actions.tsx";
import { REFUND_ACTION_LABELS, REFUND_METHOD_LABELS, REFUND_REASON_LABELS, refundCode } from "../../lib/refund-labels.ts";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";

export const Route = createFileRoute("/_store/refunds_/$refundId")({
  pendingComponent: () => <PageSkeleton />,
  component: RefundDetailPage,
});

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-foreground break-all text-right">{children}</span>
    </div>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

function nextStep(status: string, canSend: boolean): string {
  if (status === "pending") return canSend ? "Send it back through the payment gateway, or pay it by hand and mark it as paid." : "Send the money to the customer, then mark it as paid.";
  if (status === "processing") return "Waiting for the payment gateway. Check the status, or confirm it yourself after looking at the gateway's dashboard.";
  if (status === "succeeded") return "The money has been refunded. Nothing else to do.";
  if (status === "failed") return "No money was sent. Start a new refund from the order.";
  return "This refund was cancelled. No money was sent.";
}

function RefundDetailPage() {
  const { refundId } = Route.useParams();
  const queryClient = useQueryClient();
  const id = useId();
  const query = useQuery(orpc.admin.refunds.get.queryOptions({ input: { id: refundId } }));
  const [reference, setReference] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const done = (message: string) => () => {
    toast.success(message);
    void queryClient.invalidateQueries({ queryKey: orpc.admin.refunds.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.key() });
  };
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const saveReference = useMutation(orpc.admin.refunds.setReference.mutationOptions({ onSuccess: () => { setReference(null); done("Transaction ID saved.")(); }, onError }));
  const addNote = useMutation(orpc.admin.refunds.addNote.mutationOptions({ onSuccess: () => { setNote(""); done("Note added.")(); }, onError }));
  const resend = useMutation(orpc.admin.refunds.resendEmail.mutationOptions({ onSuccess: done("Email queued."), onError }));
  const [confirmRetry, setConfirmRetry] = useState(false);
  const navigate = Route.useNavigate();
  const retry = useMutation(
    orpc.admin.orders.refund.mutationOptions({
      onSuccess: (next) => { done("New refund started.")(); void navigate({ to: "/refunds/$refundId", params: { refundId: next.refundId } }); },
      // A refused gateway refund is still logged, so reload.
      onError: (e) => { onError(e); void queryClient.invalidateQueries({ queryKey: orpc.admin.refunds.key() }); },
      onSettled: () => setConfirmRetry(false),
    }),
  );

  if (query.isLoading) return <PageSkeleton />;
  const r = query.data;
  if (!r) {
    return (
      <PageContainer>
        <Alert variant="destructive">{query.error ? errorMessage(query.error) : "Refund not found."}</Alert>
      </PageContainer>
    );
  }
  const money = (n: number) => formatMoney(n, r.currency, { alwaysShowFraction: true });

  return (
    <PageContainer>
      <PageHeader title={`${refundCode(r.id)} · ${money(r.amount)}`} description={nextStep(r.status, r.canSendToGateway)} back={{ href: "/refunds", label: "Refunds" }} />
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant={r.status === "failed" ? "destructive" : "outline"}>{REFUND_STATUS_LABELS[r.status] ?? r.status}</Badge>
        <RefundActions refund={{ ...r, orderNumber: r.order.number }} />
        {r.status === "failed" && r.order.left >= r.amount ? (
          <Button size="sm" onClick={() => setConfirmRetry(true)}>Retry refund</Button>
        ) : null}
        {r.status === "succeeded" ? (
          <Button size="sm" variant="outline" disabled={resend.isPending} onClick={() => resend.mutate({ id: r.id })}>
            Resend customer email
          </Button>
        ) : null}
      </div>
      {r.failureReason ? <Alert variant="destructive">{r.failureReason}</Alert> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Money trail</CardTitle></CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Line label="Paid through">{r.provider ?? "Not recorded"}</Line>
            <Line label="Refunded by">{r.method ? (REFUND_METHOD_LABELS[r.method] ?? r.method) : "Not paid yet"}</Line>
            <Line label="Payment ID">{r.providerPaymentId ?? "—"}</Line>
            <Line label="Gateway refund ID">{r.providerRefundId ?? "—"}</Line>
            <Line label="Bank reference">{r.bankReference ?? "—"}</Line>
            <Line label="Transaction ID">{r.reference ?? "—"}</Line>
            <Line label="Started">{when(r.createdAt)}</Line>
            <Line label="Completed">{r.completedAt ? when(r.completedAt) : "—"}</Line>
            {r.providerRefundId || r.status === "cancelled" ? null : (
              <form
                className="flex flex-wrap items-end gap-2 pt-2"
                onSubmit={(e) => { e.preventDefault(); saveReference.mutate({ id: r.id, reference: reference ?? r.reference ?? "" }); }}
              >
                <Field className="min-w-48 flex-1">
                  <FieldLabel htmlFor={`${id}-ref`}>Transaction ID (optional)</FieldLabel>
                  <Input id={`${id}-ref`} autoComplete="off" maxLength={120} placeholder="UPI, QR or bank reference" value={reference ?? r.reference ?? ""} onChange={(e) => setReference(e.target.value)} />
                </Field>
                <Button type="submit" variant="outline" disabled={reference === null || saveReference.isPending}>Save</Button>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Order</CardTitle></CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Line label="Order">
              <Link to="/orders/$orderId" params={{ orderId: r.order.id }} className="underline underline-offset-2">{r.order.number}</Link>
            </Line>
            <Line label="Customer">{r.order.email ?? "—"}</Line>
            <Line label="Reason">{r.reasonCategory ? (REFUND_REASON_LABELS[r.reasonCategory] ?? r.reasonCategory) : "Not set"}</Line>
            <Line label="Details">{r.reason ?? "—"}</Line>
            <Line label="Amount paid">{money(r.order.paid)}</Line>
            <Line label="Refunded so far">{money(r.order.refunded)}</Line>
            <Line label="Waiting to be refunded">{money(r.order.open)}</Line>
            <Line label="Still refundable">{money(r.order.left)}</Line>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Timeline</CardTitle></CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <ol className="grid gap-3">
            {r.timeline.map((e, i) => (
              <li key={`${e.at}-${i}`} className="grid gap-0.5">
                <span className="text-foreground">{REFUND_ACTION_LABELS[e.action] ?? e.action}</span>
                {e.detail ? <span className="text-foreground break-all">{e.detail}</span> : null}
                <span className="text-muted-foreground text-xs">{e.by} · {when(e.at)}</span>
              </li>
            ))}
          </ol>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); addNote.mutate({ id: r.id, note: note.trim() }); }}>
            <Field className="min-w-48 flex-1">
              <FieldLabel htmlFor={`${id}-note`}>Add a note (staff only)</FieldLabel>
              <Input id={`${id}-note`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <Button type="submit" variant="outline" disabled={!note.trim() || addNote.isPending}>Add note</Button>
          </form>
        </CardContent>
      </Card>
      <ConfirmDialog
        open={confirmRetry}
        onOpenChange={setConfirmRetry}
        title={`Refund ${money(r.amount)} again?`}
        description={`Order ${r.order.number}. A new refund is started; an online payment is sent back through the gateway.`}
        confirmLabel="Retry refund"
        onConfirm={() => retry.mutate({ id: r.order.id, amount: r.amount, ...(r.reason ? { reason: r.reason } : {}) })}
      />
    </PageContainer>
  );
}
