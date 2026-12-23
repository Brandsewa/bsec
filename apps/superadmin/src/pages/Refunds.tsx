import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Button,
  Checkbox,
  Input,
  Label,
  PageContainer,
  PageHeader,
  PageSkeleton,
  ScrollTabs,
  SimpleSelect,
  StatusBadge,
  Textarea,
  toast,
} from "@bs/ui";
import type { RefundableInvoice, RefundReason, RefundView } from "@bs/contracts";
import { client } from "../lib/orpc.ts";
import { apiBase } from "../lib/config.ts";
import { messageOf } from "../lib/errors.ts";
import { useHasRole } from "../lib/user-context.tsx";
import { LoadError } from "../components/page-state.tsx";
import { Drawer, StaticTable } from "../components/parts.tsx";
import { SearchBox } from "../components/search-box.tsx";
import { fmtDate, money } from "../lib/format.ts";
import { gatewayName } from "../lib/labels.tsx";
import { useSearchText, useTab } from "../lib/url-intents.ts";

const REASONS: Array<{ value: RefundReason; label: string }> = [
  { value: "duplicate_payment", label: "Paid twice" },
  { value: "accidental_charge", label: "Charged by mistake" },
  { value: "plan_change", label: "Plan change" },
  { value: "service_issue", label: "Service problem" },
  { value: "test_payment", label: "Test payment" },
  { value: "goodwill", label: "Goodwill" },
  { value: "other", label: "Other" },
];
const reasonLabel = (r: RefundReason) => REASONS.find((x) => x.value === r)?.label ?? r;
const refundBadge = (status: RefundView["status"]) => (
  <StatusBadge tone={status === "processed" ? "success" : status === "failed" ? "destructive" : "warning"} label={status === "processed" ? "Completed" : status === "failed" ? "Failed" : "Pending"} />
);
const creditNote = (r: RefundView) => (
  <a className="inline-flex min-h-6 items-center text-primary hover:underline" href={`${apiBase()}/api/platform/refunds/${r.id}/credit-note`}>
    {r.creditNoteNumber}
  </a>
);

/** Refunds of platform invoices: pick a paid invoice, refund all or part, and follow it to the credit note. */
export function Refunds() {
  const isOwner = useHasRole("platform_owner");
  const [tab, setTab] = useTab(["invoices", "refunds"]);
  const [chosen, setChosen] = useState<RefundableInvoice | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useSearchText();
  const invoices = useQuery({ queryKey: ["platform", "refunds", "invoices"], queryFn: () => client.refunds.invoices() });
  const refunds = useQuery({ queryKey: ["platform", "refunds", "list"], queryFn: () => client.refunds.list() });

  const reload = () => {
    void invoices.refetch();
    void refunds.refetch();
  };

  if (invoices.isLoading || refunds.isLoading) return <PageSkeleton />;

  const q = search.trim().toLowerCase();
  const shownInvoices = (invoices.data ?? []).filter((i) => !q || `${i.number} ${i.storeName}`.toLowerCase().includes(q));
  const shownRefunds = (refunds.data ?? []).filter((r) => !q || `${r.invoiceNumber} ${r.storeName} ${r.creditNoteNumber ?? ""}`.toLowerCase().includes(q));

  async function check(r: RefundView) {
    setBusyId(r.id);
    try {
      const after = await client.refunds.check({ id: r.id });
      toast.success(after.status === "processed" ? "Refund completed" : after.status === "failed" ? "The refund failed" : "Still waiting for the payment provider");
      reload();
    } catch (err) {
      toast.error(messageOf(err, "Could not check the refund"));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <PageContainer size="full">
      <PageHeader title="Refunds" description="Return money a store paid the platform. The invoice stays as it is; a completed refund gets a credit note." />

      <ScrollTabs
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        tabs={[
          { id: "invoices", label: "Paid invoices", count: invoices.data?.length },
          { id: "refunds", label: "Refunds", count: refunds.data?.length },
        ]}
      />
      <SearchBox value={search} onChange={setSearch} label="Search refunds" placeholder="Store, invoice or credit note" />

      {tab === "invoices" ? (
        invoices.error && !invoices.data ? (
          <LoadError error={invoices.error} what="paid invoices" onRetry={() => void invoices.refetch()} />
        ) : (
          <StaticTable
            rows={shownInvoices}
            getRowId={(i) => i.invoiceId}
            empty={{ title: q ? "No invoices match" : "No paid invoices", description: q ? "Try another search." : "Invoices appear here once a store has paid." }}
            columns={[
              { id: "number", header: "Invoice", cell: (i) => <span className="font-medium text-foreground">{i.number}</span> },
              { id: "store", header: "Store", cell: (i) => i.storeName },
              { id: "gateway", header: "Paid through", cell: (i) => (i.gateway ? gatewayName(i.gateway) : "Outside a gateway") },
              { id: "amount", header: "Amount", className: "text-right", cell: (i) => <span className="tabular-nums">{money(i.amountPaise, i.currency)}</span> },
              { id: "refunded", header: "Refunded", className: "text-right", cell: (i) => <span className="tabular-nums">{i.refundedPaise ? money(i.refundedPaise, i.currency) : "–"}</span> },
              { id: "issued", header: "Issued", cell: (i) => fmtDate(i.issuedAt) },
            ]}
            rowActions={(i) =>
              i.refundedPaise >= i.amountPaise ? (
                <span className="text-xs text-muted-foreground">Fully refunded</span>
              ) : isOwner ? (
                <Button size="sm" variant="outline" className="bg-card" onClick={() => setChosen(i)} aria-label={`Refund ${i.number}`}>
                  Refund
                </Button>
              ) : null
            }
            card={(i) => ({ title: i.number, lines: [i.storeName, `${money(i.amountPaise, i.currency)} · ${fmtDate(i.issuedAt)}`, i.refundedPaise ? `${money(i.refundedPaise, i.currency)} refunded` : null] })}
          />
        )
      ) : refunds.error && !refunds.data ? (
        <LoadError error={refunds.error} what="refunds" onRetry={() => void refunds.refetch()} />
      ) : (
        <StaticTable
          rows={shownRefunds}
          getRowId={(r) => r.id}
          empty={{ title: q ? "No refunds match" : "No refunds yet", description: q ? "Try another search." : "Refunds you make show up here." }}
          columns={[
            {
              id: "store",
              header: "Store and invoice",
              cell: (r) => (
                <div>
                  <div className="font-medium text-foreground">{r.storeName}</div>
                  <div className="text-xs text-muted-foreground">{r.invoiceNumber}</div>
                </div>
              ),
            },
            {
              id: "reason",
              header: "Reason",
              cell: (r) => (
                <div className="max-w-64">
                  {reasonLabel(r.reason)}
                  {r.method === "manual" ? <div className="text-xs text-muted-foreground">Paid back by hand, {r.reference}</div> : null}
                  {r.note ? <div className="line-clamp-2 text-xs text-muted-foreground">{r.note}</div> : null}
                </div>
              ),
            },
            { id: "amount", header: "Amount", className: "text-right", cell: (r) => <span className="tabular-nums">{money(r.amountPaise, r.currency)}</span> },
            {
              id: "status",
              header: "Status",
              cell: (r) => (
                <div className="grid max-w-56 justify-items-start gap-1">
                  {refundBadge(r.status)}
                  {r.failureReason ? <span className="text-xs text-muted-foreground">{r.failureReason}</span> : null}
                </div>
              ),
            },
            { id: "note", header: "Credit note", cell: (r) => (r.creditNoteNumber ? creditNote(r) : "–") },
            { id: "date", header: "Date", cell: (r) => fmtDate(r.createdAt) },
          ]}
          rowActions={(r) =>
            r.status === "pending" && isOwner ? (
              <Button size="sm" variant="outline" className="bg-card" disabled={busyId === r.id} onClick={() => void check(r)}>
                Check status
              </Button>
            ) : null
          }
          card={(r) => ({ title: r.storeName, badge: refundBadge(r.status), lines: [`${money(r.amountPaise, r.currency)} · ${reasonLabel(r.reason)}`, `${r.invoiceNumber} · ${fmtDate(r.createdAt)}`, r.creditNoteNumber ? creditNote(r) : null] })}
        />
      )}

      {chosen ? (
        <RefundDrawer
          key={chosen.invoiceId}
          invoice={chosen}
          onClose={() => setChosen(null)}
          onDone={() => {
            setChosen(null);
            setTab("refunds");
            reload();
          }}
        />
      ) : null}
    </PageContainer>
  );
}

function RefundDrawer({ invoice, onClose, onDone }: { invoice: RefundableInvoice; onClose: () => void; onDone: () => void }) {
  const left = invoice.amountPaise - invoice.refundedPaise;
  const [amount, setAmount] = useState((left / 100).toFixed(2));
  const [reason, setReason] = useState<RefundReason | "">("");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState<"gateway" | "manual">(invoice.gateway ? "gateway" : "manual");
  const [reference, setReference] = useState("");
  const [cancelSub, setCancelSub] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paise = Math.round(Number(amount) * 100);
  const valid = Number.isFinite(paise) && paise >= 100 && paise <= left && reason !== "" && (method === "gateway" || reference.trim().length > 0);

  async function submit() {
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      const res = await client.refunds.create({
        invoiceId: invoice.invoiceId,
        amountPaise: paise,
        reason,
        method,
        cancelSubscription: cancelSub,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(method === "manual" ? { reference: reference.trim() } : {}),
      });
      if (res.status === "failed") {
        setError(`The refund failed: ${res.failureReason ?? "no reason given"}`);
        setConfirming(false);
        return;
      }
      toast.success(res.status === "processed" ? "Refund completed" : "Refund requested. It will complete shortly");
      if (res.subscriptionError) toast.error(`The subscription was not cancelled: ${res.subscriptionError}`);
      onDone();
    } catch (err) {
      setError(messageOf(err, "Could not refund"));
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      title={`Refund ${invoice.number}`}
      description={`${invoice.storeName} paid ${money(invoice.amountPaise, invoice.currency)}. ${money(left, invoice.currency)} can be refunded.`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" size="sm" className="bg-card" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {confirming ? (
            <Button size="sm" variant="destructive" disabled={busy || !valid} onClick={() => void submit()}>
              {busy ? "Refunding…" : `Yes, refund ${money(paise, invoice.currency)}`}
            </Button>
          ) : (
            <Button size="sm" disabled={!valid} onClick={() => setConfirming(true)}>
              Review refund
            </Button>
          )}
        </>
      }
    >
          <div className="grid gap-1.5">
            <Label htmlFor="refund-amount">Amount ({invoice.currency})</Label>
            <Input id="refund-amount" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setConfirming(false); }} className="w-48" />
          </div>
          <div className="grid gap-1.5">
            <span className="font-medium">Reason</span>
            <SimpleSelect ariaLabel="Reason" value={reason} placeholder="Choose…" onChange={(v) => { setReason(v as RefundReason); setConfirming(false); }} options={REASONS} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="refund-note">Note (optional, staff only)</Label>
            <Textarea id="refund-note" rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <span className="font-medium">How</span>
            <SimpleSelect
              ariaLabel="Method"
              value={method}
              disabled={!invoice.gateway}
              onChange={(v) => { setMethod(v as "gateway" | "manual"); setConfirming(false); }}
              options={[
                { value: "gateway", label: `Back through ${invoice.gateway ? gatewayName(invoice.gateway) : "the gateway"} (to the original payment method)` },
                { value: "manual", label: "Already paid back outside the gateway" },
              ]}
            />
          </div>
          {method === "manual" ? (
            <div className="grid gap-1.5">
              <Label htmlFor="refund-ref">Payment reference</Label>
              <Input id="refund-ref" value={reference} maxLength={120} placeholder="Bank or UPI reference" onChange={(e) => setReference(e.target.value)} />
            </div>
          ) : null}
          <label className="flex items-start gap-2">
            <Checkbox checked={cancelSub} onCheckedChange={(c) => setCancelSub(Boolean(c))} />
            <span>Also cancel the store's subscription, so it is not charged again. A refund on its own does not stop future charges.</span>
          </label>
          {error ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-2.5 font-medium text-destructive">{error}</p>
          ) : null}
    </Drawer>
  );
}
