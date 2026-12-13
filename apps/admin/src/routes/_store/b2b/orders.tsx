import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ShoppingBag, Trash2, XCircle } from "lucide-react";
import { Button, ConfirmDialog, DateRangePicker, EmptyState, Input, PageContainer, PageHeader, PageSection, PageSkeleton, ScrollTabs, TableSkeleton, Textarea, toast } from "@bs/ui";
import { DataTable, type Column } from "../../../components/data-table/data-table.tsx";
import { BulkBar } from "../../../components/data-table/toolbar-parts.tsx";
import { useTableSelection } from "../../../components/data-table/use-table-selection.ts";
import { day, dayAfterIso, dayStartIso, useDebouncedValue } from "../../../components/data-table/use-table-state.ts";
import { Pager, StageBadge } from "../../../components/b2b/b2b-parts.tsx";
import { money } from "../../../components/order-parts.tsx";
import { useStoreCurrency } from "../../../lib/use-store-currency.ts";
import { useAccess } from "../../../lib/use-can.ts";
import { B2bPlanNotice } from "../../../components/b2b/plan-notice.tsx";
import { errorMessage } from "../../../lib/errors.ts";
import { client, orpc } from "../../../lib/orpc.ts";

type Tab = "all" | "attention" | "new" | "sent" | "open" | "archived";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "all", label: "All" },
  { id: "attention", label: "Needs you" },
  { id: "new", label: "New purchase orders" },
  { id: "sent", label: "Sales orders sent" },
  { id: "open", label: "Placed" },
  { id: "archived", label: "Archived" },
];

interface Search {
  q?: string;
  tab?: Tab;
  from?: string;
  to?: string;
}

export const Route = createFileRoute("/_store/b2b/orders")({
  validateSearch: (raw: Record<string, unknown>): Search => {
    const from = day(raw["from"]);
    const to = day(raw["to"]);
    return {
      ...(typeof raw["q"] === "string" && raw["q"] ? { q: raw["q"] } : {}),
      ...(TABS.some((t) => t.id === raw["tab"]) && raw["tab"] !== "all" ? { tab: raw["tab"] as Tab } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    };
  },
  pendingComponent: () => (
    <PageSkeleton>
      <TableSkeleton rows={8} columns={8} />
    </PageSkeleton>
  ),
  component: B2bOrdersPage,
});

type Row = Awaited<ReturnType<typeof client.admin.b2b.orders.list>>["items"][number];
type BulkResult = Awaited<ReturnType<typeof client.admin.b2b.orders.archive>>;

const count = (n: number) => `${n} order${n === 1 ? "" : "s"}`;

function B2bOrdersPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currency = useStoreCurrency();
  const { can } = useAccess();
  const tab = search.tab ?? "all";
  const [page, setPage] = useState(1);
  const go = (next: Partial<Record<keyof Search, string | undefined>>) => {
    setPage(1);
    const merged = Object.fromEntries(Object.entries({ ...search, ...next }).filter(([, v]) => v && v !== "all"));
    void navigate({ to: "/b2b/orders", search: merged as Search, replace: true });
  };
  const [text, setText] = useDebouncedValue(search.q ?? "", (v) => go({ q: v.trim() }));
  const list = useQuery({
    ...orpc.admin.b2b.orders.list.queryOptions({
      input: {
        tab,
        page,
        ...(search.q ? { q: search.q } : {}),
        ...(search.from ? { from: dayStartIso(search.from) } : {}),
        ...(search.to ? { to: dayAfterIso(search.to) } : {}),
      },
    }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.items ?? [];
  const sel = useTableSelection({ rows, getId: (r: Row) => r.id, total: list.data?.total ?? 0, resetKey: JSON.stringify([tab, page, search.q, search.from, search.to]) });

  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<"cancel" | "delete" | null>(null);
  const [typed, setTyped] = useState("");

  const ask = (kind: "cancel" | "delete") => {
    setTyped("");
    setAsking(kind);
  };

  /** Runs one bulk action and says what happened, naming the first order that was skipped and why. */
  async function run(done: string, action: (ids: string[]) => Promise<BulkResult>) {
    const picked = sel.picked;
    setBusy(true);
    try {
      const res = await action(picked.map((r) => r.id));
      sel.release(new Set(res.results.filter((r) => r.ok).map((r) => r.id)));
      void queryClient.invalidateQueries({ queryKey: orpc.admin.b2b.key() });
      setAsking(null);
      const skipped = res.results.find((r) => !r.ok);
      const why = skipped ? `${picked.find((r) => r.id === skipped.id)?.number ?? "Order"}: ${skipped.reason}` : "";
      if (!skipped) toast.success(`${count(res.successCount)} ${done}.`);
      else if (res.successCount === 0) toast.error(why);
      else toast.info(`${res.successCount} ${done}, ${res.skippedCount} skipped. ${why}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<Row>[] = [
    { id: "date", header: "Date", className: "whitespace-nowrap text-muted-foreground", cell: (r) => new Date(r.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) },
    { id: "number", header: "Order", className: "whitespace-nowrap", cell: (r) => <span className="font-mono">{r.number}</span> },
    { id: "company", header: "Company", cell: (r) => <span className="block max-w-56 truncate" title={r.companyName}>{r.companyName}</span> },
    { id: "po", header: "PO number", cell: (r) => (r.buyerPoNumber ? <span className="block max-w-40 truncate" title={r.buyerPoNumber}>{r.buyerPoNumber}</span> : <span className="text-muted-foreground">—</span>) },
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

  const filtered = Boolean(search.q || search.from || search.to);
  const skippable = asking === "cancel" ? sel.picked.filter((r) => !r.canCancel).length : 0;

  return (
    <PageContainer>
      <PageHeader title="B2B orders" description="Purchase orders from your trade buyers, from request to payment." />
      <PageSection>
        <B2bPlanNotice />
        <ScrollTabs tabs={TABS} value={tab} onChange={(v) => go({ tab: v })} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Input type="search" aria-label="Search B2B orders" placeholder="Search by order number, company or PO number" value={text} onChange={(e) => setText(e.target.value)} className="w-full max-w-sm" />
          <DateRangePicker emptyLabel="Date: any date" from={search.from} to={search.to} onChange={(from, to) => go({ from, to })} />
        </div>

        <BulkBar count={sel.count} noun="order" total={list.data?.total ?? 0} allResults={false} pageFullySelected={false} onSelectAllResults={sel.selectAllResults} onClear={sel.clear}>
          {tab === "archived" ? (
            <>
              {can("orders.write") ? (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void run("unarchived", (ids) => client.admin.b2b.orders.archive({ ids, archived: false }))}>
                  <ArchiveRestore aria-hidden /> Unarchive
                </Button>
              ) : null}
              {can("orders.delete") ? (
                <Button variant="destructive" size="sm" disabled={busy} onClick={() => ask("delete")}>
                  <Trash2 aria-hidden /> Delete
                </Button>
              ) : null}
            </>
          ) : (
            <>
              {can("orders.write") ? (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void run("archived", (ids) => client.admin.b2b.orders.archive({ ids, archived: true }))}>
                  <Archive aria-hidden /> Archive
                </Button>
              ) : null}
              {can("orders.cancel") ? (
                <Button variant="destructive" size="sm" disabled={busy} onClick={() => ask("cancel")}>
                  <XCircle aria-hidden /> Cancel
                </Button>
              ) : null}
            </>
          )}
        </BulkBar>

        <DataTable
          columns={columns}
          rows={rows}
          getRowId={(r) => r.id}
          isLoading={list.isLoading}
          isFetching={list.isFetching}
          error={list.isError ? { message: errorMessage(list.error), onRetry: () => void list.refetch() } : null}
          selectedIds={sel.selectedIds}
          onToggleRow={sel.toggleRow}
          onTogglePage={sel.togglePage}
          onRowClick={(r) => void navigate({ to: "/b2b/orders/$id", params: { id: r.id } })}
          empty={
            filtered ? (
              <EmptyState icon={ShoppingBag} title="No orders match" description="Try a different search or date range." />
            ) : tab === "archived" ? (
              <EmptyState icon={Archive} title="Nothing archived" description="Archived orders are kept here. Only these can be deleted." />
            ) : (
              <EmptyState icon={ShoppingBag} title="No B2B orders yet" description="Orders appear here when a trade buyer sends a purchase order, or when you create one from a company." />
            )
          }
        />
        <Pager page={page} pageSize={25} total={list.data?.total ?? 0} onPage={setPage} />
      </PageSection>

      <ConfirmDialog
        open={asking === "cancel"}
        onOpenChange={(open) => !open && setAsking(null)}
        title={`Cancel ${count(sel.count)}?`}
        description={`The buyer is told why. Placed orders that have not been dispatched release their stock, and confirmed money shows as due back.${skippable > 0 ? ` ${count(skippable)} cannot be cancelled and will be skipped.` : ""}`}
        confirmLabel="Cancel orders"
        cancelLabel="Keep orders"
        destructive
        pending={busy}
        confirmDisabled={!typed.trim()}
        onConfirm={() => void run("cancelled", (ids) => client.admin.b2b.orders.cancel({ ids, reason: typed }))}
      >
        <Textarea aria-label="Reason shown to the buyer" placeholder="Reason shown to the buyer" rows={3} value={typed} onChange={(e) => setTyped(e.target.value)} />
      </ConfirmDialog>

      <ConfirmDialog
        open={asking === "delete"}
        onOpenChange={(open) => !open && setAsking(null)}
        title={`Permanently delete ${count(sel.count)}?`}
        description='This removes the order with its messages and payment records. An order that was placed also loses its ordinary order, invoices and book entries. It cannot be undone. Type "DELETE" to confirm.'
        confirmLabel="Delete"
        destructive
        pending={busy}
        confirmDisabled={typed.trim() !== "DELETE"}
        onConfirm={() => void run("deleted", (ids) => client.admin.b2b.orders.delete({ ids }))}
      >
        <Input aria-label="Type DELETE to confirm" placeholder="DELETE" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </ConfirmDialog>
    </PageContainer>
  );
}
