import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Banknote } from "lucide-react";
import { formatMoney } from "@bs/contracts/money";
import { Badge, EmptyState, PageContainer, PageHeader, PageSkeleton, ScrollTabs, TableSkeleton } from "@bs/ui";
import { DataTable, type Column } from "../../components/data-table/data-table.tsx";
import { Pagination } from "../../components/data-table/pagination.tsx";
import { TableToolbar } from "../../components/data-table/table-toolbar.tsx";
import { REFUND_STATUS_LABELS, RefundActions } from "../../components/refund-actions.tsx";
import { oneOf, parsePaging, text, useDebouncedValue, useUrlTableState } from "../../components/data-table/use-table-state.ts";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";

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
const METHOD_LABELS: Record<string, string> = {
  original_payment_method: "Original payment method",
  upi: "UPI",
  bank_transfer: "Bank transfer",
  cash: "Cash",
  manual: "Manual",
  other: "Other",
};

function parseRefundsSearch(raw: Record<string, unknown>) {
  return { view: (oneOf(raw["view"], VIEWS.map((v) => v.id)) as View) ?? "all", q: text(raw["q"]), ...parsePaging(raw) };
}

type Row = {
  id: string;
  orderId: string;
  orderNumber: string;
  customerEmail: string | null;
  amount: number;
  currency: string;
  status: string;
  method: string | null;
  reference: string | null;
  reason: string | null;
  failureReason: string | null;
  createdAt: string;
};

const COLUMNS: Column<Row>[] = [
  { id: "date", header: "Date", cell: (r) => new Date(r.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) },
  { id: "order", header: "Order", cell: (r) => <span className="font-medium text-foreground">{r.orderNumber}</span> },
  { id: "customer", header: "Customer", cell: (r) => r.customerEmail || "—" },
  { id: "amount", header: "Amount", cell: (r) => formatMoney(r.amount, r.currency, { alwaysShowFraction: true }) },
  { id: "status", header: "Status", cell: (r) => <Badge variant={r.status === "failed" ? "destructive" : "outline"}>{REFUND_STATUS_LABELS[r.status] ?? r.status}</Badge> },
  { id: "method", header: "Method", cell: (r) => (r.method ? (METHOD_LABELS[r.method] ?? r.method) : "Not recorded") },
  { id: "reference", header: "Reference", cell: (r) => <span className="font-mono text-xs break-all">{r.reference || "—"}</span> },
  { id: "reason", header: "Reason", cell: (r) => r.reason || "—" },
  { id: "note", header: "Problem", cell: (r) => r.failureReason || "—" },
];

export function RefundsPage() {
  const navigate = useNavigate();
  const [s, update] = useUrlTableState(parseRefundsSearch);
  const [searchText, setSearchText] = useDebouncedValue(s.q ?? "", (val) => update({ q: val.trim() || undefined, page: undefined }));
  const query = useQuery(
    orpc.admin.refunds.list.queryOptions({
      input: { status: s.view === "all" ? undefined : s.view, search: s.q?.trim() || undefined, page: s.page, pageSize: s.size },
      placeholderData: keepPreviousData,
    }),
  );
  const rows: Row[] = query.data?.items ?? [];
  const total = query.data?.total ?? 0;

  return (
    <PageContainer size="full">
      <PageHeader title="Refunds" description="Every refund recorded for your orders. Open a row to see the order." />
      <div className="grid grid-cols-1 gap-3">
        <ScrollTabs tabs={[...VIEWS]} value={s.view} onChange={(id) => update({ view: id as View, page: undefined })} />
        <TableToolbar
          searchLabel="Search refunds"
          searchPlaceholder="Search order #, email or reference..."
          searchText={searchText}
          onSearchText={setSearchText}
          resultCount={total}
          noun="refunds"
        />
        <DataTable
          rows={rows}
          columns={COLUMNS}
          getRowId={(r) => r.id}
          isLoading={query.isLoading}
          isFetching={query.isFetching}
          error={query.isError ? { message: errorMessage(query.error), onRetry: () => void query.refetch() } : null}
          empty={<EmptyState icon={Banknote} title="No refunds" description="Refunds you record on orders and returns appear here." />}
          rowActions={(r) => <RefundActions refund={r} />}
          onRowClick={(r) => void navigate({ to: "/orders/$orderId", params: { orderId: r.orderId } })}
        />
        <Pagination
          page={s.page}
          pageSize={s.size}
          total={total}
          onPageChange={(page) => update({ page })}
          onPageSizeChange={(size) => update({ size, page: undefined })}
        />
      </div>
    </PageContainer>
  );
}
