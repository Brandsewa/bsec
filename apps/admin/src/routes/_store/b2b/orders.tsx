import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ShoppingBag } from "lucide-react";
import { EmptyState, Input, PageContainer, PageHeader, PageSection, PageSkeleton, ScrollTabs, TableSkeleton } from "@bs/ui";
import { DataTable, type Column } from "../../../components/data-table/data-table.tsx";
import { useDebouncedValue } from "../../../components/data-table/use-table-state.ts";
import { Pager, StageBadge } from "../../../components/b2b/b2b-parts.tsx";
import { money } from "../../../components/order-parts.tsx";
import { useStoreCurrency } from "../../../lib/use-store-currency.ts";
import { B2bPlanNotice } from "../../../components/b2b/plan-notice.tsx";
import { errorMessage } from "../../../lib/errors.ts";
import { orpc, type client } from "../../../lib/orpc.ts";

type Tab = "all" | "attention" | "new" | "sent" | "open";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "all", label: "All" },
  { id: "attention", label: "Needs you" },
  { id: "new", label: "New purchase orders" },
  { id: "sent", label: "Sales orders sent" },
  { id: "open", label: "Placed" },
];

export const Route = createFileRoute("/_store/b2b/orders")({
  validateSearch: (raw: Record<string, unknown>): { q?: string; tab?: Tab } => ({
    ...(typeof raw["q"] === "string" && raw["q"] ? { q: raw["q"] } : {}),
    ...(TABS.some((t) => t.id === raw["tab"]) && raw["tab"] !== "all" ? { tab: raw["tab"] as Tab } : {}),
  }),
  pendingComponent: () => (
    <PageSkeleton>
      <TableSkeleton rows={8} columns={6} />
    </PageSkeleton>
  ),
  component: B2bOrdersPage,
});

type Row = Awaited<ReturnType<typeof client.admin.b2b.orders.list>>["items"][number];

function B2bOrdersPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const currency = useStoreCurrency();
  const tab = search.tab ?? "all";
  const [page, setPage] = useState(1);
  const go = (next: { q?: string; tab?: Tab }) => {
    setPage(1);
    void navigate({ to: "/b2b/orders", search: { ...search, ...next }, replace: true });
  };
  const [text, setText] = useDebouncedValue(search.q ?? "", (v) => go({ q: v.trim() }));
  const list = useQuery({ ...orpc.admin.b2b.orders.list.queryOptions({ input: { tab, page, ...(search.q ? { q: search.q } : {}) } }), placeholderData: keepPreviousData });

  const columns: Column<Row>[] = [
    { id: "number", header: "Order", cell: (r) => <span className="font-mono">{r.number}</span> },
    { id: "company", header: "Company", cell: (r) => <span>{r.companyName}{r.buyerPoNumber ? <span className="block text-xs text-muted-foreground">PO {r.buyerPoNumber}</span> : null}</span> },
    { id: "stage", header: "Status", cell: (r) => <StageBadge stage={r.stage} /> },
    {
      id: "attention",
      header: "To check",
      cell: (r) => (
        <span className="text-xs">
          {r.toVerify > 0 ? <span className="block">Payment {money(r.toVerify, currency)}</span> : null}
          {r.openClaim > 0 ? <span className="block text-destructive">Claim {money(r.openClaim, currency)}</span> : null}
          {r.overdue ? <span className="block text-destructive">Overdue</span> : null}
        </span>
      ),
    },
    { id: "total", header: "Total", className: "text-right", cell: (r) => <span className="tabular-nums">{money(r.grandTotal, currency)}</span> },
    { id: "owed", header: "Owed", className: "text-right", cell: (r) => <span className="tabular-nums">{r.stage === "po_submitted" ? "" : money(r.owed, currency)}</span> },
  ];

  return (
    <PageContainer>
      <PageHeader title="B2B orders" description="Purchase orders from your trade buyers, from request to payment." />
      <PageSection>
        <B2bPlanNotice />
        <ScrollTabs tabs={TABS} value={tab} onChange={(v) => go({ tab: v as Tab })} />
        <Input type="search" aria-label="Search B2B orders" placeholder="Search by order number, company or PO number" value={text} onChange={(e) => setText(e.target.value)} className="max-w-sm" />
        <DataTable
          columns={columns}
          rows={list.data?.items ?? []}
          getRowId={(r) => r.id}
          isLoading={list.isLoading}
          isFetching={list.isFetching}
          error={list.isError ? { message: errorMessage(list.error), onRetry: () => void list.refetch() } : null}
          onRowClick={(r) => void navigate({ to: "/b2b/orders/$id", params: { id: r.id } })}
          empty={<EmptyState icon={ShoppingBag} title="No B2B orders yet" description="Orders appear here when a trade buyer submits a purchase order on your store." />}
        />
        <Pager page={page} pageSize={25} total={list.data?.total ?? 0} onPage={setPage} />
      </PageSection>
    </PageContainer>
  );
}
