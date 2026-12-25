import { must } from "../../../components/b2b/b2b-parts.tsx";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Download, PackageCheck } from "lucide-react";
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Field,
  FieldLabel,
  Input,
  PageContainer,
  PageHeader,
  PageSection,
  PageSkeleton,
  SectionCard,
  SimpleSelect,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from "@bs/ui";
import type { B2bBalanceDue, B2bOrderDetail, B2bSalesOrderData } from "@bs/contracts";
import { fromMinor, LabeledInput, StageBadge, toCount, toMinor } from "../../../components/b2b/b2b-parts.tsx";
import { money } from "../../../components/order-parts.tsx";
import { useAccess } from "../../../lib/use-can.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { downloadB2bVoucherPdf, downloadTradeOrderPdf } from "../../../lib/invoice-download.ts";
import { B2bPlanNotice, useB2bPlanIncluded } from "../../../components/b2b/plan-notice.tsx";
import { client, orpc } from "../../../lib/orpc.ts";

export const Route = createFileRoute("/_store/b2b/orders_/$id")({
  pendingComponent: () => <PageSkeleton />,
  component: B2bOrderPage,
});

const BALANCE_OPTIONS: Array<{ value: B2bBalanceDue; label: string }> = [
  { value: "before_dispatch", label: "Before dispatch" },
  { value: "on_delivery", label: "On delivery" },
  { value: "after_delivery", label: "Days after delivery" },
  { value: "after_invoice", label: "Days after invoice" },
];

const METHOD_LABEL: Record<string, string> = { online: "Online", bank_transfer: "Bank transfer", cash: "Cash", cheque: "Cheque", other: "Other", refund: "Refund to buyer" };
const REASON_LABEL: Record<string, string> = { paying_rest_later: "Paying the rest later", damaged: "Damaged goods", short_delivery: "Short delivery", wrong_item: "Wrong item", other: "Other" };
const CLAIM_LABEL: Record<string, string> = { damaged: "Damaged", short: "Short delivery", wrong: "Wrong item", other: "Other" };
const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { dateStyle: "medium" });

function useRefresh() {
  const queryClient = useQueryClient();
  return (message: string) => {
    toast.success(message);
    void queryClient.invalidateQueries({ queryKey: orpc.admin.b2b.key() });
  };
}

const onError = (err: unknown) => toast.error(errorMessage(err));

function B2bOrderPage() {
  const { id } = Route.useParams();
  const query = useQuery(orpc.admin.b2b.orders.get.queryOptions({ input: { id } }));
  if (query.isLoading) return <PageSkeleton />;
  if (query.isError || !query.data) {
    return (
      <PageContainer>
        <EmptyState icon={AlertTriangle} title="Could not load this order" description={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>Try again</Button>} />
      </PageContainer>
    );
  }
  // A new version or a new status starts the editor again from what the server holds.
  return <OrderView key={`${query.data.id}:${query.data.version}:${query.data.stage}`} order={query.data} />;
}

function OrderView({ order }: { order: B2bOrderDetail }) {
  const { can } = useAccess();
  const included = useB2bPlanIncluded();
  const editable = included && can("orders.write") && ["po_submitted", "so_sent", "change_requested", "expired"].includes(order.stage) && order.money.verified === 0 && order.money.submitted === 0;
  return (
    <PageContainer>
      <PageHeader
        title={`Order ${order.number}`}
        description={`${order.company.name}${order.company.gstin ? ` · GSTIN ${order.company.gstin}` : ""}${order.buyerPoNumber ? ` · Buyer PO ${order.buyerPoNumber}` : ""}`}
        aside={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <StageBadge stage={order.stage} />
          {order.archived ? <Badge variant="outline">Archived</Badge> : null}
          {order.overdue ? <Badge variant="destructive">Overdue</Badge> : null}
          {order.receivedAt ? <Badge variant="success">Buyer confirmed receipt {when(order.receivedAt)}</Badge> : null}
          {order.validUntil && order.stage === "so_sent" ? <span className="text-sm text-muted-foreground">Valid until {when(order.validUntil)}</span> : null}
          <Button variant="outline" size="sm" onClick={() => void downloadTradeOrderPdf(order.id, "po", `PO-${order.number}.pdf`).catch(onError)}>
            <Download aria-hidden /> Purchase order PDF
          </Button>
          {order.version > 0 ? (
            <Button variant="outline" size="sm" onClick={() => void downloadTradeOrderPdf(order.id, "so", `SO-${order.number}.pdf`).catch(onError)}>
              <Download aria-hidden /> Sales order PDF
            </Button>
          ) : null}
          {order.orderId ? (
            <Button size="sm" nativeButton={false} render={<Link to="/orders/$orderId" params={{ orderId: order.orderId }} />}>
              <PackageCheck aria-hidden /> Open order {order.delivery?.orderNumber} to dispatch
            </Button>
          ) : null}
        </div>
        }
      />
      <PageSection>
        <B2bPlanNotice />
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="grid min-w-0 gap-4">
            {editable ? <SalesOrderEditor order={order} /> : <Summary order={order} />}
            {order.stage !== "po_submitted" ? <Payments order={order} /> : null}
            {order.claims.length > 0 ? <Claims order={order} /> : null}
          </div>
          <div className="grid min-w-0 gap-4">
            <SectionCard title="Delivery address">
              <address className="text-sm not-italic">
                <span className="block font-medium">{[order.shippingAddress["companyName"], order.shippingAddress["fullName"]].filter(Boolean).join(" · ")}</span>
                <span className="block">{[order.shippingAddress["addressLine1"], order.shippingAddress["addressLine2"]].filter(Boolean).join(", ")}</span>
                <span className="block">{[order.shippingAddress["city"], order.shippingAddress["state"], order.shippingAddress["pincode"]].filter(Boolean).join(", ")}</span>
                <span className="block">{order.shippingAddress["phone"]}</span>
              </address>
              {order.buyer ? <p className="mt-2 text-sm break-words text-muted-foreground">Ordered by {order.buyer.name || order.buyer.email} ({order.buyer.email})</p> : null}
            </SectionCard>
            <Conversation order={order} />
          </div>
        </div>
      </PageSection>
    </PageContainer>
  );
}

function Totals({ rows }: { rows: Array<[string, string, boolean?]> }) {
  return (
    <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
      {rows.map(([label, value, strong]) => (
        <div key={label} className="contents">
          <dt className={strong ? "font-semibold" : "text-muted-foreground"}>{label}</dt>
          <dd className={`text-right tabular-nums ${strong ? "font-semibold" : ""}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** GST is shown as part of the total when prices already include it, and as an addition when they do not. */
function totalRows(m: (v: number) => string, goods: number, charges: number, tax: number, total: number): Array<[string, string, boolean?]> {
  const included = total === goods + charges;
  return [
    ["Goods", m(goods)],
    ["Freight and charges", m(charges)],
    ...(included ? [] : ([["GST", m(tax)]] as Array<[string, string]>)),
    ["Total", m(total), true],
    ...(included && tax > 0 ? ([["Includes GST of", m(tax)]] as Array<[string, string]>) : []),
  ];
}

function Summary({ order }: { order: B2bOrderDetail }) {
  const m = (v: number) => money(v, order.currency);
  const charges = order.shippingAmount + order.packagingAmount + order.otherAmount;
  return (
    <SectionCard title="Sales order" description={order.termsText}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Item</TableHead>
            <TableHead className="text-right">Qty</TableHead>
            <TableHead className="text-right">Price</TableHead>
            <TableHead className="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {order.lines.filter((l) => l.quantity > 0).map((l) => (
            <TableRow key={l.id}>
              <TableCell>{l.productTitle}{l.variantTitle && l.variantTitle !== "Default Title" ? ` (${l.variantTitle})` : ""}</TableCell>
              <TableCell className="text-right tabular-nums">{l.quantity}</TableCell>
              <TableCell className="text-right tabular-nums">{m(l.unitPrice)}</TableCell>
              <TableCell className="text-right tabular-nums">{m(l.unitPrice * l.quantity)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="mt-3">
        <Totals rows={totalRows(m, order.subtotal, charges, order.taxTotal, order.grandTotal)} />
      </div>
    </SectionCard>
  );
}

function SalesOrderEditor({ order }: { order: B2bOrderDetail }) {
  const refresh = useRefresh();
  const account = useQuery(orpc.admin.b2b.companies.statement.queryOptions({ input: { id: order.company.id } })).data;
  const overLimit = account && account.creditLimit !== null && account.outstanding >= account.creditLimit;
  const sentBefore = order.version > 0;
  const startTerm = order.defaults.paymentTerms.find((t) => t.id === order.defaults.termId) ?? must(order.defaults.paymentTerms[0]);
  const [lines, setLines] = useState(() => order.lines.map((l) => ({ id: l.id, quantity: String(l.quantity), unitPrice: fromMinor(l.unitPrice), priceReason: l.priceReason ?? "" })));
  const [shipping, setShipping] = useState(fromMinor(order.shippingAmount));
  const [packaging, setPackaging] = useState(fromMinor(order.packagingAmount));
  const [other, setOther] = useState(fromMinor(order.otherAmount));
  const [otherLabel, setOtherLabel] = useState(order.otherLabel ?? "");
  const sentTerm = order.defaults.paymentTerms.find((t) => t.name === order.termName && t.advancePercent === order.advancePercent && t.balanceDays === order.balanceDays);
  const [termId, setTermId] = useState(sentBefore ? (sentTerm?.id ?? "custom") : startTerm.id);
  const [advance, setAdvance] = useState(String(sentBefore ? order.advancePercent : startTerm.advancePercent));
  const [balanceDue, setBalanceDue] = useState<B2bBalanceDue>(sentBefore ? order.balanceDue : startTerm.balanceDue);
  const [days, setDays] = useState(String(sentBefore ? order.balanceDays : startTerm.balanceDays));
  const [online, setOnline] = useState(sentBefore ? order.allowOnline : order.defaults.allowOnline);
  const [bank, setBank] = useState(sentBefore ? order.allowBankTransfer : order.defaults.allowBankTransfer);
  const [valid, setValid] = useState(String(order.defaults.validityDays));
  const [note, setNote] = useState(order.merchantNote ?? "");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<{ subtotal: number; taxTotal: number; grandTotal: number; minOrderValue: number } | null>(null);

  function pickTerm(id: string) {
    setTermId(id);
    const term = order.defaults.paymentTerms.find((t) => t.id === id);
    if (!term) return;
    setAdvance(String(term.advancePercent));
    setBalanceDue(term.balanceDue);
    setDays(String(term.balanceDays));
  }

  function build(): B2bSalesOrderData | null {
    const parsed = lines.map((l) => ({ id: l.id, quantity: toCount(l.quantity), unitPrice: toMinor(l.unitPrice), priceReason: l.priceReason.trim() || null }));
    const charges = [shipping, packaging, other].map((v) => (v.trim() ? toMinor(v) : 0));
    const numbers = [toCount(advance), toCount(days || "0"), toCount(valid)];
    if (parsed.some((l) => l.quantity === null || l.unitPrice === null) || charges.includes(null) || numbers.includes(null)) {
      toast.error("Check the quantities, prices, charges and days: numbers only.");
      return null;
    }
    return {
      id: order.id,
      lines: parsed.map((l) => ({ id: l.id, quantity: must(l.quantity), unitPrice: must(l.unitPrice), priceReason: l.priceReason })),
      shippingAmount: must(charges[0]),
      packagingAmount: must(charges[1]),
      otherAmount: must(charges[2]),
      otherLabel: otherLabel.trim() || null,
      termName: order.defaults.paymentTerms.find((t) => t.id === termId)?.name ?? "",
      advancePercent: must(numbers[0]),
      balanceDue,
      balanceDays: must(numbers[1]),
      allowOnline: online,
      allowBankTransfer: bank,
      validDays: must(numbers[2]),
      merchantNote: note.trim() || null,
    };
  }

  const check = useMutation({ mutationFn: (input: B2bSalesOrderData) => client.admin.b2b.orders.preview(input), onSuccess: setPreview, onError });
  const send = useMutation({ mutationFn: (input: B2bSalesOrderData) => client.admin.b2b.orders.send(input), onSuccess: () => refresh("Sales order sent to the buyer"), onError });
  const decline = useMutation({ mutationFn: () => client.admin.b2b.orders.decline({ id: order.id, reason }), onSuccess: () => refresh("Order declined"), onError });

  const update = (id: string, patch: Partial<(typeof lines)[number]>) => {
    setPreview(null);
    setLines((all) => all.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };
  const m = (v: number) => money(v, order.currency);

  return (
    <>
      <SectionCard title={sentBefore ? "Revise the sales order" : "Prepare the sales order"} description="Set quantity to 0 to remove an item. A changed price needs a reason.">
        {account && (account.overdue > 0 || account.creditLimit !== null) ? (
          <p className={`mb-3 rounded-lg border border-border bg-muted/40 p-3 text-sm ${account.overdue > 0 || overLimit ? "text-destructive" : ""}`}>
            {order.company.name} owes {money(account.outstanding, order.currency)}
            {account.creditLimit !== null ? ` of a ${money(account.creditLimit, order.currency)} credit limit` : ""}
            {account.overdue > 0 ? `; ${money(account.overdue, order.currency)} is overdue (${account.overdueOrders.join(", ")})` : ""}.
          </p>
        ) : null}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead className="text-right">Asked / stock</TableHead>
              <TableHead>Quantity</TableHead>
              <TableHead>Unit price</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {order.lines.map((l) => {
              const draft = must(lines.find((d) => d.id === l.id));
              const changed = toMinor(draft.unitPrice) !== l.listUnitPrice;
              const name = `${l.productTitle}${l.variantTitle && l.variantTitle !== "Default Title" ? ` (${l.variantTitle})` : ""}`;
              const short = l.stock !== null && (toCount(draft.quantity) ?? 0) > l.stock;
              return (
                <TableRow key={l.id}>
                  <TableCell className="w-full max-w-0 min-w-40">
                    <span className="block truncate" title={name}>{name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{l.sku} · list {m(l.listUnitPrice)}</span>
                    {changed ? <Input aria-label={`Reason for the price of ${name}`} placeholder="Reason for the new price" className="mt-1" value={draft.priceReason} onChange={(e) => update(l.id, { priceReason: e.target.value })} /> : null}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap tabular-nums">{l.requestedQty} / <span className={short ? "font-semibold text-destructive" : "text-muted-foreground"}>{l.stock ?? "not tracked"}</span></TableCell>
                  <TableCell><Input aria-label={`Quantity of ${name}`} inputMode="numeric" className="w-20" value={draft.quantity} onChange={(e) => update(l.id, { quantity: e.target.value })} /></TableCell>
                  <TableCell><Input aria-label={`Unit price of ${name}`} inputMode="decimal" className="w-24" value={draft.unitPrice} onChange={(e) => update(l.id, { unitPrice: e.target.value })} /></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </SectionCard>

      <SectionCard title="Charges and payment">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <LabeledInput label="Shipping" inputMode="decimal" value={shipping} onChange={(v) => { setShipping(v); setPreview(null); }} />
          <LabeledInput label="Packaging" inputMode="decimal" value={packaging} onChange={(v) => { setPackaging(v); setPreview(null); }} />
          <LabeledInput label="Other charge" inputMode="decimal" value={other} onChange={(v) => { setOther(v); setPreview(null); }} />
          <LabeledInput label="Other charge is for" value={otherLabel} onChange={setOtherLabel} />
          <Field>
            <FieldLabel htmlFor="b2b-term">Payment terms</FieldLabel>
            <SimpleSelect id="b2b-term" value={termId} onChange={pickTerm} options={[...order.defaults.paymentTerms.map((t) => ({ value: t.id, label: t.name })), { value: "custom", label: "Custom" }]} />
          </Field>
          <LabeledInput label="Advance %" inputMode="numeric" value={advance} onChange={(v) => { setAdvance(v); setTermId("custom"); }} />
          <Field>
            <FieldLabel htmlFor="b2b-balance">Balance is due</FieldLabel>
            <SimpleSelect id="b2b-balance" value={balanceDue} onChange={(v) => { setBalanceDue(v as B2bBalanceDue); setTermId("custom"); }} options={BALANCE_OPTIONS} />
          </Field>
          <LabeledInput label="Days (for days after)" inputMode="numeric" value={days} onChange={(v) => { setDays(v); setTermId("custom"); }} />
          <LabeledInput label="Valid for (days)" inputMode="numeric" value={valid} onChange={setValid} />
        </div>
        <div className="mt-3 flex flex-wrap gap-5 text-sm">
          <label className="flex items-center gap-2"><Checkbox checked={online} onCheckedChange={(v) => setOnline(v === true)} /> Online payment</label>
          <label className="flex items-center gap-2"><Checkbox checked={bank} onCheckedChange={(v) => setBank(v === true)} /> Bank transfer</label>
        </div>
        <Field className="mt-3">
          <FieldLabel htmlFor="b2b-note">Note to the buyer</FieldLabel>
          <Textarea id="b2b-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
        </Field>
        {preview ? (
          <div className="mt-4" aria-live="polite">
            <Totals rows={totalRows(m, preview.subtotal, [shipping, packaging, other].reduce((sum, v) => sum + (toMinor(v) ?? 0), 0), preview.taxTotal, preview.grandTotal)} />
            {preview.subtotal < preview.minOrderValue ? (
              <p className="mt-2 text-sm text-destructive">The goods are below this price list's minimum order value of {m(preview.minOrderValue)}. You can still send the sales order.</p>
            ) : null}
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeclining(true)}>Decline</Button>
          <Button variant="outline" disabled={check.isPending} onClick={() => { const input = build(); if (input) check.mutate(input); }}>
            Check totals
          </Button>
          <Button disabled={send.isPending} onClick={() => { const input = build(); if (input) send.mutate(input); }}>
            {send.isPending ? "Sending..." : sentBefore ? "Send revised sales order" : "Send sales order"}
          </Button>
        </div>
      </SectionCard>

      <ConfirmDialog
        open={declining}
        onOpenChange={setDeclining}
        title="Decline this order?"
        description="The buyer is told why."
        confirmLabel="Decline"
        destructive
        pending={decline.isPending}
        confirmDisabled={!reason.trim()}
        onConfirm={() => decline.mutate()}
      >
        <Textarea aria-label="Reason for declining" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
      </ConfirmDialog>
    </>
  );
}

function Payments({ order }: { order: B2bOrderDetail }) {
  const { can } = useAccess();
  const refresh = useRefresh();
  const m = (v: number) => money(v, order.currency);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("bank_transfer");
  const [reference, setReference] = useState("");
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const verify = useMutation({
    mutationFn: (input: { paymentId: string; approve: boolean; reason?: string }) => client.admin.b2b.orders.verifyPayment(input),
    onSuccess: () => { setRejecting(null); setReason(""); refresh("Payment updated"); },
    onError,
  });
  const record = useMutation({
    mutationFn: () => client.admin.b2b.orders.recordPayment({ id: order.id, amount: toMinor(amount) ?? 0, method: method as "cash", ...(reference.trim() ? { reference } : {}) }),
    onSuccess: () => { setAmount(""); setReference(""); refresh("Payment recorded"); },
    onError,
  });
  const place = useMutation({ mutationFn: () => client.admin.b2b.orders.place({ id: order.id }), onSuccess: () => refresh("Order created"), onError });

  const methods = ["bank_transfer", "cash", "cheque", "other", ...(order.money.refundDue > 0 ? ["refund"] : [])];
  const canPlace = order.stage === "so_sent" && order.money.verified + order.money.submitted >= order.money.advanceAmount;

  return (
    <SectionCard title="Payments" description={order.termsText}>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2">
        {[
          ["Total", m(order.grandTotal)],
          ...(order.money.deducted > 0 ? [["Claim deductions", `-${m(order.money.deducted)}`]] : []),
          ["Confirmed", m(order.money.verified)],
          ...(order.money.submitted > 0 ? [["Waiting for your check", m(order.money.submitted)]] : []),
          ["Still owed", m(order.money.owed)],
          ...(order.money.refundDue > 0 ? [["Due back to buyer", m(order.money.refundDue)]] : []),
        ].map(([label, value]) => (
          <div key={label} className="rounded-(--radius-field) bg-surface-sunken px-3 py-2.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 text-base font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {order.balanceDueOn && order.money.owed > 0 ? <p className="mt-2 text-sm text-muted-foreground">Balance due {when(order.balanceDueOn)}</p> : null}
      {order.money.verified < order.money.dispatchNeeds && order.stage === "confirmed" ? (
        <p className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-sm">Do not dispatch yet: {m(order.money.dispatchNeeds)} must be confirmed first.</p>
      ) : null}

      {order.payments.length > 0 ? (
        <div className="mt-3">
          <Table aria-label="Payments">
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Paid by</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">{order.payments.some((p) => p.voucherNumber) ? "Voucher" : <span className="sr-only">Actions</span>}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {order.payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{when(p.createdAt)}</TableCell>
                  <TableCell>
                    {METHOD_LABEL[p.method] ?? p.method}
                    {p.reference ? <span className="block font-mono text-xs text-muted-foreground">{p.reference}</span> : null}
                    {p.shortReason ? <span className="block text-muted-foreground">Paid less: {REASON_LABEL[p.shortReason] ?? p.shortReason}. {p.shortNote}</span> : null}
                    {p.rejectReason ? <span className="block text-destructive">Not accepted: {p.rejectReason}</span> : null}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{m(p.amount)}</TableCell>
                  <TableCell>
                    <Badge variant={p.status === "verified" ? "success" : p.status === "rejected" ? "destructive" : "warning"}>{p.status === "verified" ? "Confirmed" : p.status === "rejected" ? "Rejected" : "To check"}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      {p.status === "submitted" && can("orders.write") ? (
                        <>
                          <Button size="sm" disabled={verify.isPending} onClick={() => verify.mutate({ paymentId: p.id, approve: true })}>Money received</Button>
                          <Button size="sm" variant="outline" onClick={() => setRejecting(p.id)}>Not received</Button>
                        </>
                      ) : null}
                      {p.voucherNumber ? (
                        <Button size="sm" variant="outline" aria-label={`Download ${p.method === "refund" ? "refund" : "receipt"} voucher ${p.voucherNumber}`} onClick={() => void downloadB2bVoucherPdf(p.id, `${p.voucherNumber}.pdf`).catch(onError)}>
                          <Download aria-hidden /> {p.voucherNumber}
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}

      {can("orders.write") && (order.money.owed > 0 || order.money.refundDue > 0) && !["po_submitted", "change_requested", "declined"].includes(order.stage) ? (
        <div className="mt-4 grid gap-3 border-t border-border/60 pt-4 sm:grid-cols-4">
          <LabeledInput label="Record a payment" inputMode="decimal" value={amount} onChange={setAmount} />
          <Field>
            <FieldLabel htmlFor="b2b-method">Method</FieldLabel>
            <SimpleSelect id="b2b-method" value={method} onChange={setMethod} options={methods.map((v) => ({ value: v, label: must(METHOD_LABEL[v]) }))} />
          </Field>
          <LabeledInput label="Reference" value={reference} onChange={setReference} />
          <Button className="self-end" variant="outline" disabled={record.isPending || toMinor(amount) === null} onClick={() => record.mutate()}>Record</Button>
        </div>
      ) : null}
      {canPlace && order.lines.some((l) => l.stock !== null && l.quantity > l.stock) ? (
        <p className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-sm">The advance is in, but an item is out of stock. Add stock and create the order, or refund the buyer.</p>
      ) : null}
      {canPlace && can("orders.write") ? (
        <Button className="mt-3" disabled={place.isPending} onClick={() => place.mutate()}>Create the order now</Button>
      ) : null}

      <ConfirmDialog
        open={rejecting !== null}
        onOpenChange={(open) => !open && setRejecting(null)}
        title="Money not received?"
        description="The buyer is told, and nothing can be dispatched against this payment."
        confirmLabel="Reject payment"
        destructive
        pending={verify.isPending}
        confirmDisabled={!reason.trim()}
        onConfirm={() => rejecting && verify.mutate({ paymentId: rejecting, approve: false, reason })}
      >
        <Textarea aria-label="Reason shown to the buyer" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
      </ConfirmDialog>
    </SectionCard>
  );
}

function Claims({ order }: { order: B2bOrderDetail }) {
  const { can } = useAccess();
  const refresh = useRefresh();
  const m = (v: number) => money(v, order.currency);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const decide = useMutation({
    mutationFn: (input: { claimId: string; decision: "accepted" | "partly_accepted" | "rejected"; acceptedAmount?: number; note?: string }) => client.admin.b2b.orders.decideClaim(input),
    onSuccess: () => { setAmount(""); setNote(""); refresh("Claim answered"); },
    onError,
  });

  return (
    <SectionCard title="Claims" description="Accepting issues a credit note and reduces what the buyer owes.">
      <ul className="divide-y divide-border/60">
        {order.claims.map((c) => (
          <li key={c.id} className="space-y-2 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{CLAIM_LABEL[c.type] ?? c.type}: {m(c.amount)} · {when(c.createdAt)}</p>
              {c.status !== "open" ? <Badge variant={c.status === "rejected" ? "destructive" : "success"}>{c.status === "rejected" ? "Rejected" : `Accepted ${m(c.acceptedAmount)}`}</Badge> : null}
            </div>
            <p className="text-muted-foreground">{c.note}</p>
            {c.status !== "open" && c.acceptedAmount > 0 ? <p className="text-muted-foreground">If the buyer is GST registered, check in the GST portal (IMS) that they accepted the credit note: your tax reduces only then.</p> : null}
            <ul>{c.lines.map((l) => <li key={l.orderItemId}>{l.quantity} × {l.title}: {m(l.amount)}</li>)}</ul>
            {c.photos && c.photos.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {c.photos.map((photo, i) => (
                  <li key={photo.id}>
                    <a href={photo.url} target="_blank" rel="noreferrer">
                      <img src={photo.url} alt={`Claim photo ${i + 1}`} loading="lazy" className="size-20 rounded-md border border-border object-cover" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
            {c.decisionNote ? <p className="text-muted-foreground">Your answer: {c.decisionNote}</p> : null}
            {c.status === "open" && can("orders.write") ? (
              <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                <LabeledInput label="Note to the buyer (needed unless you accept in full)" value={note} onChange={setNote} />
                <LabeledInput label="Part amount" inputMode="decimal" value={amount} onChange={setAmount} />
                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ claimId: c.id, decision: "accepted", ...(note ? { note } : {}) })}>Accept {m(c.amount)}</Button>
                  <Button size="sm" variant="outline" disabled={decide.isPending || toMinor(amount) === null} onClick={() => decide.mutate({ claimId: c.id, decision: "partly_accepted", acceptedAmount: must(toMinor(amount)), note })}>Accept part</Button>
                  <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ claimId: c.id, decision: "rejected", note })}>Reject</Button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

const AUTHOR = { merchant: "You", buyer: "Buyer" } as const;
const KIND_LABEL = { message: "", change: "asked for a change", note: "added a note", decline: "declined", cancel: "cancelled the order" } as const;

/** Everything said on this order, oldest first, with a reply that reaches the buyer by email. */
function Conversation({ order }: { order: B2bOrderDetail }) {
  const { can } = useAccess();
  const refresh = useRefresh();
  const [body, setBody] = useState("");
  const send = useMutation({
    mutationFn: () => client.admin.b2b.orders.message({ id: order.id, body }),
    onSuccess: () => {
      setBody("");
      refresh("Message sent to the buyer");
    },
    onError,
  });
  return (
    <SectionCard title="Conversation" description="The buyer sees this on their order and is emailed when you write.">
      {order.messages.length === 0 ? (
        <p className="text-sm text-muted-foreground">No messages yet.</p>
      ) : (
        <ol className="space-y-3 border-l border-border pl-3">
          {order.messages.map((msg) => (
            <li key={msg.id} className="text-sm">
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{msg.author === "buyer" ? msg.authorName || AUTHOR.buyer : msg.authorName || AUTHOR.merchant}</span> {KIND_LABEL[msg.kind]} ·{" "}
                <time dateTime={msg.createdAt}>{new Date(msg.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</time>
              </p>
              <p className="break-words whitespace-pre-wrap">{msg.body}</p>
            </li>
          ))}
        </ol>
      )}
      {can("orders.write") ? (
        <form
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          <Textarea aria-label="Message to the buyer" placeholder="Write to the buyer" rows={2} maxLength={2000} required value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={send.isPending || !body.trim()}>{send.isPending ? "Sending..." : "Send message"}</Button>
          </div>
        </form>
      ) : null}
    </SectionCard>
  );
}
