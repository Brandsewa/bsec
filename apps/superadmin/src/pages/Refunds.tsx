import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Button,
  Checkbox,
  EmptyState,
  Input,
  Label,
  PageContainer,
  PageHeader,
  PageSkeleton,
  ScrollTabs,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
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
import type { RefundableInvoice, RefundReason, RefundView } from "@bs/contracts";
import { formatMoney } from "@bs/contracts/money";
import { client } from "../lib/orpc.ts";
import { apiBase } from "../lib/config.ts";
import { messageOf } from "../lib/errors.ts";
import { useHasRole } from "../lib/user-context.tsx";
import { SearchBox } from "../components/search-box.tsx";
import { useSearchText } from "../lib/url-intents.ts";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN");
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
const chip = (status: RefundView["status"]) =>
  status === "processed"
    ? "rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
    : status === "failed"
      ? "rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive"
      : "rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400";

/** Refunds of platform invoices: pick a paid invoice, refund all or part, and follow it to the credit note. */
export function Refunds() {
  const isOwner = useHasRole("platform_owner");
  const [tab, setTab] = useState<"invoices" | "refunds">("invoices");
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
      <PageHeader title="Refunds" description="Return money a store paid Brand Sewa. The invoice stays as it is; a completed refund gets a credit note." />

      <div className="my-4 flex flex-wrap items-center justify-between gap-3">
        <SearchBox value={search} onChange={setSearch} label="Search refunds" placeholder="Store, invoice or credit note" />
        <ScrollTabs
          value={tab}
          onChange={(v) => setTab(v as "invoices" | "refunds")}
          tabs={[
            { id: "invoices", label: "Paid invoices", count: invoices.data?.length ?? 0 },
            { id: "refunds", label: "Refunds", count: refunds.data?.length ?? 0 },
          ]}
        />
      </div>

      {tab === "invoices" ? (
        shownInvoices.length === 0 ? (
          <EmptyState title="No paid invoices" description="Invoices appear here once a store has paid." />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="px-4">Invoice</TableHead>
                  <TableHead>Store</TableHead>
                  <TableHead>Paid through</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Refunded</TableHead>
                  <TableHead className="px-4 text-right">
                    <span className="sr-only">Refund</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownInvoices.map((i) => (
                  <TableRow key={i.invoiceId} className="hover:bg-muted/30">
                    <TableCell className="px-4">
                      <div className="font-mono text-xs font-semibold text-foreground">{i.number}</div>
                      <div className="text-[11px] text-muted-foreground">{day(i.issuedAt)}</div>
                    </TableCell>
                    <TableCell className="text-xs text-foreground">{i.storeName}</TableCell>
                    <TableCell className="text-xs capitalize text-muted-foreground">{i.gateway ?? "Outside a gateway"}</TableCell>
                    <TableCell className="text-xs tabular-nums text-foreground">{formatMoney(i.amountPaise, i.currency)}</TableCell>
                    <TableCell className="text-xs tabular-nums text-muted-foreground">{i.refundedPaise ? formatMoney(i.refundedPaise, i.currency) : "-"}</TableCell>
                    <TableCell className="px-4 text-right">
                      {isOwner && i.refundedPaise < i.amountPaise ? (
                        <Button size="sm" variant="outline" onClick={() => setChosen(i)}>
                          Refund
                        </Button>
                      ) : i.refundedPaise >= i.amountPaise ? (
                        <span className="text-[11px] text-muted-foreground">Fully refunded</span>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )
      ) : shownRefunds.length === 0 ? (
        <EmptyState title="No refunds yet" description="Refunds you make show up here." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="px-4">Date</TableHead>
                <TableHead>Store and invoice</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="px-4 text-right">Credit note</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shownRefunds.map((r) => (
                <TableRow key={r.id} className="hover:bg-muted/30">
                  <TableCell className="px-4 text-xs text-muted-foreground">{day(r.createdAt)}</TableCell>
                  <TableCell>
                    <div className="text-xs font-medium text-foreground">{r.storeName}</div>
                    <div className="font-mono text-[11px] text-muted-foreground">{r.invoiceNumber}</div>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {reasonLabel(r.reason)}
                    {r.method === "manual" ? ` · manual (${r.reference})` : ""}
                    {r.note ? <div className="text-[11px]">{r.note}</div> : null}
                  </TableCell>
                  <TableCell className="text-xs tabular-nums text-foreground">{formatMoney(r.amountPaise, r.currency)}</TableCell>
                  <TableCell>
                    <span className={chip(r.status)}>{r.status === "processed" ? "Completed" : r.status === "failed" ? "Failed" : "Pending"}</span>
                    {r.failureReason ? <div className="mt-1 max-w-56 text-[11px] text-muted-foreground">{r.failureReason}</div> : null}
                  </TableCell>
                  <TableCell className="px-4 text-right">
                    {r.creditNoteNumber ? (
                      <a className="font-mono text-[11px] text-foreground underline underline-offset-2" href={`${apiBase()}/api/platform/refunds/${r.id}/credit-note`}>
                        {r.creditNoteNumber}
                      </a>
                    ) : r.status === "pending" && isOwner ? (
                      <Button size="sm" variant="outline" disabled={busyId === r.id} onClick={() => void check(r)}>
                        Check status
                      </Button>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">-</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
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
    <Sheet open onOpenChange={(o) => (o ? undefined : onClose())}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 data-[side=right]:sm:w-[40vw] data-[side=right]:sm:min-w-[480px] data-[side=right]:sm:max-w-[760px]">
        <SheetHeader className="border-b border-border/60 p-5 sm:p-8 sm:pb-5">
          <SheetTitle className="text-base font-semibold">Refund {invoice.number}</SheetTitle>
          <SheetDescription>
            {invoice.storeName} paid {formatMoney(invoice.amountPaise, invoice.currency)}. {formatMoney(left, invoice.currency)} can be refunded.
          </SheetDescription>
        </SheetHeader>
        <div className="grid flex-1 content-start gap-6 overflow-y-auto p-5 text-xs sm:p-8">
          <div className="grid gap-1.5">
            <Label htmlFor="refund-amount" className="text-xs font-semibold">Amount ({invoice.currency})</Label>
            <Input id="refund-amount" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setConfirming(false); }} className="w-48" />
          </div>
          <div className="grid gap-1.5">
            <span className="font-semibold">Reason</span>
            <SimpleSelect ariaLabel="Reason" value={reason} placeholder="Choose..." onChange={(v) => { setReason(v as RefundReason); setConfirming(false); }} options={REASONS} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="refund-note" className="text-xs font-semibold">Note (optional, staff only)</Label>
            <Textarea id="refund-note" rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <span className="font-semibold">How</span>
            <SimpleSelect
              ariaLabel="Method"
              value={method}
              disabled={!invoice.gateway}
              onChange={(v) => { setMethod(v as "gateway" | "manual"); setConfirming(false); }}
              options={[
                { value: "gateway", label: `Back through ${invoice.gateway ?? "the gateway"} (to the original payment method)` },
                { value: "manual", label: "Already paid back outside the gateway" },
              ]}
            />
          </div>
          {method === "manual" ? (
            <div className="grid gap-1.5">
              <Label htmlFor="refund-ref" className="text-xs font-semibold">Payment reference</Label>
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
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border/60 p-4 sm:px-8">
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          {confirming ? (
            <Button size="sm" variant="destructive" disabled={busy || !valid} onClick={() => void submit()}>
              {busy ? "Refunding..." : `Yes, refund ${formatMoney(paise, invoice.currency)}`}
            </Button>
          ) : (
            <Button size="sm" disabled={!valid} onClick={() => setConfirming(true)}>Review refund</Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
