import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Download, Eye, Store, Undo2 } from "lucide-react";
import { PageContainer, PageHeader, ScrollTabs, SimpleSelect, StatusBadge } from "@bs/ui";
import { useDebounced } from "@bs/ui/command";
import { ListView, sortKeys, type ListFilter } from "../../components/list-view.tsx";
import { LoadError } from "../../components/page-state.tsx";
import { StaticTable } from "../../components/parts.tsx";
import { RowMenu } from "../../components/row-menu.tsx";
import { SearchBox } from "../../components/search-box.tsx";
import { StoreCell } from "../../components/store-cell.tsx";
import { apiBase } from "../../lib/config.ts";
import { client } from "../../lib/orpc.ts";
import { fmtDate, fmtDateTime, money } from "../../lib/format.ts";
import { StateBadge, gatewayName, stateLabel, stateOptions } from "../../lib/labels.tsx";
import { useSearchText, useTab } from "../../lib/url-intents.ts";
import { useHasRole } from "../../lib/user-context.tsx";

type Row = Awaited<ReturnType<typeof client.lists.invoices>>["rows"][number];

/** The invoice PDF from the platform API: opened in the browser, or saved. */
export const invoicePdfUrl = (id: string, download = false) => `${apiBase()}/api/platform/invoices/${encodeURIComponent(id)}/pdf${download ? "?download=1" : ""}`;

const SORTS = [
  ["issued_desc", "Newest first"],
  ["issued_asc", "Oldest first"],
  ["amount_desc", "Highest amount"],
  ["amount_asc", "Lowest amount"],
  ["store_asc", "Store A to Z"],
  ["store_desc", "Store Z to A"],
  ["number_desc", "Number, newest"],
  ["number_asc", "Number, oldest"],
  ["status_asc", "Status A to Z"],
  ["status_desc", "Status Z to A"],
] as const;
const FILTERS: ListFilter[] = [
  { key: "status", label: "Status", options: [...stateOptions("invoice"), ["refunded", "Refunded"]] },
  { key: "currency", label: "Currency", options: [["INR", "INR"], ["USD", "USD"]] },
  { key: "gateway", label: "Paid through", options: [["razorpay", "Razorpay"], ["cashfree", "Cashfree"], ["paypal", "PayPal"]] },
  { kind: "date", label: "Issued" },
];

const refunded = (r: Row) => (r.refundedPaise > 0 ? (r.refundedPaise >= r.amountPaise ? "Refunded" : `${money(r.refundedPaise, r.currency)} refunded`) : null);

/** Invoices the platform issued to stores. With `tenantId`, one store's invoices (the store page's Billing tab). */
export function InvoicesList({ tenantId }: { tenantId?: string }) {
  const navigate = useNavigate();
  const isOwner = useHasRole("platform_owner");
  return (
    <ListView<Row>
      id={tenantId ? "store-invoices" : "invoices"}
      noun="invoice"
      load={(input) => client.lists.invoices(input)}
      getRowId={(r) => r.id}
      {...(tenantId ? { fixed: { tenantId } } : {})}
      filters={FILTERS}
      sorts={tenantId ? SORTS.filter(([k]) => !k.startsWith("store")) : SORTS}
      searchPlaceholder={tenantId ? "Invoice number" : "Invoice number or store"}
      empty={{ title: "No invoices yet", description: "An invoice is made each time a store pays, and at the start of a trial." }}
      columns={[
        {
          id: "number",
          header: "Invoice",
          sort: sortKeys("number"),
          cell: (r) => (
            <a href={invoicePdfUrl(r.id)} target="_blank" rel="noopener" className="inline-flex min-h-6 items-center font-medium text-foreground hover:underline" aria-label={`Open invoice ${r.number} in a new tab`}>
              {r.number}
            </a>
          ),
        },
        ...(tenantId ? [] : [{ id: "store", header: "Store", sort: sortKeys("store"), cell: (r: Row) => <StoreCell id={r.tenantId} name={r.storeName} tab="billing" /> }]),
        { id: "taxable", header: "Before tax", optional: true, defaultHidden: true, className: "text-right", cell: (r) => <span className="tabular-nums">{money(r.amountPaise - r.taxPaise, r.currency)}</span> },
        { id: "tax", header: "GST", optional: true, className: "text-right", cell: (r) => <span className="tabular-nums">{r.taxPaise ? money(r.taxPaise, r.currency) : "–"}</span> },
        { id: "amount", header: "Total", sort: sortKeys("amount"), className: "text-right", cell: (r) => <span className="font-medium text-foreground tabular-nums">{money(r.amountPaise, r.currency)}</span> },
        {
          id: "status",
          header: "Status",
          sort: sortKeys("status"),
          cell: (r) => (
            <div className="grid justify-items-start gap-1">
              <StateBadge kind="invoice" value={r.status} />
              {refunded(r) ? <span className="text-xs text-muted-foreground">{refunded(r)}</span> : null}
            </div>
          ),
        },
        {
          id: "gateway",
          header: "Paid through",
          optional: true,
          cell: (r) => (
            <span className="flex flex-wrap items-center gap-1.5">
              {r.gateway ? gatewayName(r.gateway) : "–"}
              {r.gatewayMode === "test" ? <StatusBadge tone="neutral" label="Test" /> : null}
            </span>
          ),
        },
        { id: "issued", header: "Issued", sort: sortKeys("issued"), cell: (r) => <span className="whitespace-nowrap">{fmtDate(r.issuedAt)}</span> },
      ]}
      rowActions={(r) => (
        <RowMenu
          label={r.number}
          actions={[
            { label: "View", icon: Eye, onSelect: () => void window.open(invoicePdfUrl(r.id), "_blank", "noopener") },
            { label: "Download", icon: Download, onSelect: () => window.location.assign(invoicePdfUrl(r.id, true)) },
            !tenantId && { label: "Open store", icon: Store, onSelect: () => void navigate({ to: "/stores/$id" as never, params: { id: r.tenantId } as never } as never) },
            isOwner && r.status === "paid" && r.amountPaise > 0 && r.refundedPaise < r.amountPaise && { label: "Refund", icon: Undo2, separated: true, onSelect: () => void navigate({ to: "/billing/refunds" as never, search: { q: r.number } as never } as never) },
          ]}
        />
      )}
      card={(r) => ({ title: r.number, badge: <StateBadge kind="invoice" value={r.status} />, lines: [tenantId ? null : r.storeName, `${money(r.amountPaise, r.currency)} · ${fmtDate(r.issuedAt)}`, refunded(r)] })}
      exportAs={{
        name: "invoices",
        header: ["Invoice", "Store", "Currency", "Before tax", "GST", "Total", "Refunded", "Status", "Paid through", "Issued", "Paid"],
        row: (r) => [r.number, r.storeName, r.currency, (r.amountPaise - r.taxPaise) / 100, r.taxPaise / 100, r.amountPaise / 100, r.refundedPaise / 100, stateLabel("invoice", r.status), r.gateway ? gatewayName(r.gateway) : "", fmtDate(r.issuedAt, ""), fmtDate(r.paidAt, "")],
      }}
    />
  );
}

const PROVIDERS = ["cod", "razorpay", "cashfree", "stripe", "paypal"].map((v) => ({ value: v, label: gatewayName(v) }));
const PAY_STATUS = ["created", "captured", "failed", "refunded"].map((v) => ({ value: v, label: stateLabel("payment", v) }));

/** Payments shoppers made in stores. This money goes to the store, not to the platform. */
function StorePayments() {
  const [search, setSearch] = useSearchText();
  const q = useDebounced(search.trim(), 250);
  const [status, setStatus] = useState("");
  const [provider, setProvider] = useState("");
  const query = useQuery({
    queryKey: ["platform", "store-transactions", q, status, provider],
    queryFn: () => client.ledger.storeTransactions({ limit: 200, ...(q ? { search: q } : {}), ...(status ? { status } : {}), ...(provider ? { provider } : {}) }),
    placeholderData: (prev) => prev,
  });
  const rows = query.data ?? [];
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={search} onChange={setSearch} label="Search store payments" placeholder="Store or order number" />
        <SimpleSelect value={status || "any"} onChange={(v) => setStatus(v === "any" ? "" : v)} options={[{ value: "any", label: "Status: any" }, ...PAY_STATUS]} ariaLabel="Status" className="w-40 bg-card" />
        <SimpleSelect value={provider || "any"} onChange={(v) => setProvider(v === "any" ? "" : v)} options={[{ value: "any", label: "Method: any" }, ...PROVIDERS]} ariaLabel="Payment method" className="w-44 bg-card" />
      </div>
      <p className="text-sm text-muted-foreground">Money shoppers paid to stores. It is not platform income.{rows.length === 200 ? " Showing the latest 200; search or filter to find older ones." : ""}</p>
      {query.error && !query.data ? (
        <LoadError error={query.error} what="store payments" onRetry={() => void query.refetch()} />
      ) : query.isLoading ? null : (
        <StaticTable
          rows={rows}
          getRowId={(t) => t.id}
          empty={{ title: q || status || provider ? "No payments match" : "No store payments yet" }}
          columns={[
            { id: "store", header: "Store", cell: (t) => <StoreCell id={t.tenantId} name={t.tenantName} /> },
            { id: "order", header: "Order", cell: (t) => t.orderNumber ?? "–" },
            { id: "method", header: "Method", cell: (t) => gatewayName(t.provider) },
            { id: "amount", header: "Amount", className: "text-right", cell: (t) => <span className="font-medium text-foreground tabular-nums">{money(t.amount, t.currency)}</span> },
            { id: "status", header: "Status", cell: (t) => <StateBadge kind="payment" value={t.status} /> },
            { id: "date", header: "Date", cell: (t) => fmtDateTime(t.createdAt) },
          ]}
          card={(t) => ({ title: t.tenantName ?? "Store", badge: <StateBadge kind="payment" value={t.status} />, lines: [`${money(t.amount, t.currency)} · ${gatewayName(t.provider)}`, `Order ${t.orderNumber ?? "–"} · ${fmtDateTime(t.createdAt)}`] })}
        />
      )}
    </div>
  );
}

export function Invoices() {
  const [tab, setTab] = useTab(["invoices", "payments"], { transactions: "payments" });
  return (
    <PageContainer size="full">
      <PageHeader title="Invoices" description="Invoices for what stores pay the platform. Payments shoppers make in stores are on their own tab." />
      <ScrollTabs
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        tabs={[
          { id: "invoices", label: "Platform invoices" },
          { id: "payments", label: "Store payments" },
        ]}
      />
      {tab === "invoices" ? <InvoicesList /> : <StorePayments />}
    </PageContainer>
  );
}
