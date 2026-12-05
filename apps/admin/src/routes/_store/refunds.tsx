import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Banknote, Download } from "lucide-react";
import { useState } from "react";
import { formatMoney } from "@bs/contracts/money";
import { Badge, Button, DateRangePicker, EmptyState, MetricCard, PageContainer, PageHeader, PageSkeleton, ScrollTabs, SimpleSelect, TableSkeleton, toast } from "@bs/ui";
import { DataTable, type Column } from "../../components/data-table/data-table.tsx";
import { fetchAllPages } from "../../components/data-table/fetch-all.ts";
import { Pagination } from "../../components/data-table/pagination.tsx";
import { TableToolbar } from "../../components/data-table/table-toolbar.tsx";
import { day, dayAfterIso, dayStartIso, oneOf, parsePaging, text, useDebouncedValue, useUrlTableState } from "../../components/data-table/use-table-state.ts";
import { REFUND_STATUS_LABELS, RefundActions } from "../../components/refund-actions.tsx";
import { REFUND_METHOD_LABELS, REFUND_REASON_LABELS, refundCode } from "../../lib/refund-labels.ts";
import { downloadCsv, toCsv } from "../../lib/csv.ts";
import { errorMessage } from "../../lib/errors.ts";
import { client, orpc } from "../../lib/orpc.ts";

export const Route = createFileRoute("/_store/refunds")({
  pendingComponent: () => (
    <PageSkeleton>
      <TableSkeleton rows={6} columns={6} />
    </PageSkeleton>
  ),
  component: RefundsPage,
});

const STATUSES = ["pending", "processing", "succeeded", "failed", "cancelled"] as const;
type Status = (typeof STATUSES)[number];
type View = "all" | Status;
const VIEWS: ReadonlyArray<{ id: View; label: string }> = [{ id: "all", label: "All refunds" }, ...STATUSES.map((id) => ({ id, label: REFUND_STATUS_LABELS[id] ?? id }))];
const METHOD_OPTIONS = [{ value: "all", label: "All methods" }, ...["original_payment_method", "upi", "bank_transfer", "cash", "other"].map((value) => ({ value, label: REFUND_METHOD_LABELS[value] ?? value }))];

function parseRefundsSearch(raw: Record<string, unknown>) {
  return {
    view: (oneOf(raw["view"], VIEWS.map((v) => v.id)) as View) ?? "all",
    q: text(raw["q"]),
    method: oneOf(raw["method"], METHOD_OPTIONS.map((m) => m.value)) ?? "all",
    from: day(raw["from"]),
    to: day(raw["to"]),
    ...parsePaging(raw),
  };
}

type Row = Awaited<ReturnType<typeof client.admin.refunds.list>>["items"][number];

const waiting = (r: Row) => {
  const days = Math.floor((Date.now() - new Date(r.createdAt).getTime()) / 86_400_000);
  return r.status === "pending" || r.status === "processing" ? (days === 0 ? "Today" : `${days} day${days === 1 ? "" : "s"}`) : "—";
};

const COLUMNS: Column<Row>[] = [
  { id: "code", header: "Refund", cell: (r) => <span className="font-mono text-xs">{refundCode(r.id)}</span> },
  { id: "date", header: "Date", cell: (r) => new Date(r.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) },
  { id: "order", header: "Order", cell: (r) => <span className="font-medium text-foreground">{r.orderNumber}</span> },
  { id: "customer", header: "Customer", cell: (r) => r.customerEmail || "—" },
  { id: "amount", header: "Amount", cell: (r) => formatMoney(r.amount, r.currency, { alwaysShowFraction: true }) },
  { id: "status", header: "Status", cell: (r) => <Badge variant={r.status === "failed" ? "destructive" : "outline"}>{r.awaitingApproval ? "Needs approval" : (REFUND_STATUS_LABELS[r.status] ?? r.status)}</Badge> },
  { id: "waiting", header: "Waiting", cell: waiting },
  { id: "method", header: "Method", cell: (r) => (r.method ? (REFUND_METHOD_LABELS[r.method] ?? r.method) : "Not paid yet") },
  { id: "reference", header: "Transaction ID", cell: (r) => <span className="font-mono text-xs break-all">{r.reference || "—"}</span> },
  { id: "reason", header: "Reason", cell: (r) => (r.reasonCategory ? (REFUND_REASON_LABELS[r.reasonCategory] ?? r.reasonCategory) : r.reason || "—") },
];

const CSV_HEADER = ["Refund", "Date", "Order", "Customer email", "Amount", "Currency", "Status", "Method", "Transaction ID", "Bank reference", "Reason type", "Reason", "Completed"];
const csvRow = (r: Row) => [refundCode(r.id), r.createdAt, r.orderNumber, r.customerEmail ?? "", (r.amount / 100).toFixed(2), r.currency, r.status, r.method ?? "", r.reference ?? "", r.bankReference ?? "", r.reasonCategory ?? "", r.reason ?? "", r.completedAt ?? ""];

export function RefundsPage() {
  const navigate = useNavigate();
  const [s, update] = useUrlTableState(parseRefundsSearch);
  const [searchText, setSearchText] = useDebouncedValue(s.q ?? "", (val) => update({ q: val.trim() || undefined, page: undefined }));
  const [exporting, setExporting] = useState(false);
  const filters = {
    status: s.view === "all" ? undefined : s.view,
    method: s.method === "all" ? undefined : s.method,
    search: s.q?.trim() || undefined,
    dateFrom: s.from ? dayStartIso(s.from) : undefined,
    dateTo: s.to ? dayAfterIso(s.to) : undefined,
  };
  const query = useQuery(orpc.admin.refunds.list.queryOptions({ input: { ...filters, page: s.page, pageSize: s.size }, placeholderData: keepPreviousData }));
  const summary = useQuery(orpc.admin.refunds.summary.queryOptions());
  const rows: Row[] = query.data?.items ?? [];
  const total = query.data?.total ?? 0;

  // Amounts are never added across currencies.
  const card = (status: Status, month = false) => {
    const found = (summary.data?.items ?? []).filter((i) => i.status === status);
    const count = found.reduce((n, i) => n + (month ? i.monthCount : i.count), 0);
    const amounts = found.filter((i) => (month ? i.monthTotal : i.total) > 0).map((i) => formatMoney(month ? i.monthTotal : i.total, i.currency));
    return amounts.length ? `${amounts.join(" + ")} (${count})` : "0";
  };

  async function exportCsv() {
    setExporting(true);
    try {
      const all = await fetchAllPages<Row>((offset, limit) => client.admin.refunds.list({ ...filters, page: offset / limit + 1, pageSize: limit }));
      downloadCsv("refunds.csv", toCsv(CSV_HEADER, all.rows.map(csvRow)));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageContainer size="full">
      <PageHeader title="Refunds" description="Every refund for your orders. Open one to see its money trail and history." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label="Waiting to be paid" value={card("pending")} />
        <MetricCard label="Processing" value={card("processing")} />
        <MetricCard label="Failed" value={card("failed")} />
        <MetricCard label="Refunded this month" value={card("succeeded", true)} />
      </div>
      <div className="grid grid-cols-1 gap-3">
        <ScrollTabs tabs={[...VIEWS]} value={s.view} onChange={(id) => update({ view: id as View, page: undefined })} />
        <TableToolbar
          searchLabel="Search refunds"
          searchPlaceholder="Search refund code, order #, email or transaction ID..."
          searchText={searchText}
          onSearchText={setSearchText}
          resultCount={total}
          noun="refunds"
          filters={
            <div className="flex flex-wrap items-center gap-2">
              <SimpleSelect ariaLabel="Method filter" className="w-full md:w-52" value={s.method} onChange={(method) => update({ method, page: undefined })} options={METHOD_OPTIONS} />
              <DateRangePicker className="w-full justify-start md:w-auto" emptyLabel="Started: any date" from={s.from} to={s.to} onChange={(from, to) => update({ from, to, page: undefined })} />
            </div>
          }
          trailing={
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={exporting || total === 0} onClick={() => void exportCsv()}>
              <Download className="size-3.5" /> {exporting ? "Exporting..." : "Export CSV"}
            </Button>
          }
        />
        <DataTable
          rows={rows}
          columns={COLUMNS}
          getRowId={(r) => r.id}
          isLoading={query.isLoading}
          isFetching={query.isFetching}
          error={query.isError ? { message: errorMessage(query.error), onRetry: () => void query.refetch() } : null}
          empty={<EmptyState icon={Banknote} title="No refunds" description="Refunds from orders, returns and cancellations appear here." />}
          rowActions={(r) => <RefundActions refund={{ ...r, canApprove: query.data?.canApprove ?? false }} />}
          onRowClick={(r) => void navigate({ to: "/refunds/$refundId", params: { refundId: r.id } })}
        />
        <Pagination page={s.page} pageSize={s.size} total={total} onPageChange={(page) => update({ page })} onPageSizeChange={(size) => update({ size, page: undefined })} />
      </div>
    </PageContainer>
  );
}
