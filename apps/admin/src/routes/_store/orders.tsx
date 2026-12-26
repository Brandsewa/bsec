import { createFileRoute, Link, useNavigate, useRouteContext } from "@tanstack/react-router";
import { Archive, ArchiveRestore, CheckCircle2, Clock, Copy, Download, ExternalLink, FileText, IndianRupee, MoreHorizontal, PackageCheck, Plus, ShoppingBag, Trash2, TrendingUp, Truck, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { MetricCard, MetricCardSkeleton, PageContainer, PageHeader, PageSection, PageSkeleton, TableSkeleton, toast } from "@bs/ui";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button } from "@bs/ui";
import { Checkbox } from "@bs/ui";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@bs/ui";
import { Input } from "@bs/ui";
import { Field } from "@bs/ui";
import { ConfirmDialog } from "@bs/ui";
import { DataTable, type Column } from "../../components/data-table/data-table.tsx";
import { fetchAllPages } from "../../components/data-table/fetch-all.ts";
import { Pagination } from "../../components/data-table/pagination.tsx";
import { TableToolbar } from "../../components/data-table/table-toolbar.tsx";
import { BulkBar, ColumnsMenu, FilterChips, type FilterChip } from "../../components/data-table/toolbar-parts.tsx";
import { useBulkRunner } from "../../components/data-table/use-bulk-runner.ts";
import { useTableSelection } from "../../components/data-table/use-table-selection.ts";
import {
  compactSearch,
  day,
  dayAfterIso,
  dayStartIso,
  flag,
  oneOf,
  parsePaging,
  text,
  useColumnVisibility,
  useDebouncedValue,
  useUrlTableState,
} from "../../components/data-table/use-table-state.ts";
import { DateRangePicker } from "@bs/ui";
import { PHONE_TAG, StatusBadge, money } from "../../components/order-parts.tsx";
import { useStoreCurrency } from "../../lib/use-store-currency.ts";
import { useIsMobile } from "../../hooks/use-mobile.ts";
import { ScrollTabs } from "@bs/ui";
import { SimpleSelect } from "@bs/ui";
import { downloadCsv, toCsv } from "../../lib/csv.ts";
import { errorMessage } from "../../lib/errors.ts";
import { client, orpc } from "../../lib/orpc.ts";
import { useAccess } from "../../lib/use-can.ts";

// ---------------------------------------------------------------------------------------------------------------
// URL state (the source of truth for filters, sort, search and paging)
// ---------------------------------------------------------------------------------------------------------------

type SavedView = "all" | "unfulfilled" | "unpaid" | "cod_to_confirm" | "rto" | "open" | "closed" | "archived";
type Sort = "placed_desc" | "placed_asc" | "total_desc" | "total_asc";

const VIEWS: ReadonlyArray<{ id: SavedView; label: string }> = [
  { id: "all", label: "All orders" },
  { id: "open", label: "Open" },
  { id: "unfulfilled", label: "Unfulfilled" },
  { id: "unpaid", label: "Unpaid" },
  { id: "cod_to_confirm", label: "COD to confirm" },
  { id: "rto", label: "RTO / Returns" },
  { id: "closed", label: "Closed" },
  { id: "archived", label: "Archived" },
];

const SORTS: ReadonlyArray<{ id: Sort; label: string }> = [
  { id: "placed_desc", label: "Newest first" },
  { id: "placed_asc", label: "Oldest first" },
  { id: "total_desc", label: "Highest total" },
  { id: "total_asc", label: "Lowest total" },
];
const PAYMENT_OPTIONS = [
  ["pending", "Pending"],
  ["paid", "Paid"],
  ["cod_pending", "COD pending"],
  ["cod_collected", "COD collected"],
  ["failed", "Failed"],
  ["refunded", "Refunded"],
  ["cancelled", "Cancelled"],
] as const;
const FULFILLMENT_OPTIONS = [
  ["unfulfilled", "Unfulfilled"],
  ["partially_fulfilled", "Partially fulfilled"],
  ["fulfilled", "Fulfilled"],
  ["delivered", "Delivered"],
  ["rto", "RTO"],
] as const;
const STATUS_OPTIONS = [
  ["pending", "Pending"],
  ["confirmed", "Confirmed"],
  ["processing", "Processing"],
  ["partially_fulfilled", "Partially fulfilled"],
  ["fulfilled", "Fulfilled"],
  ["delivered", "Delivered"],
  ["cancelled", "Cancelled"],
  ["returned", "Returned"],
] as const;
// The same two channels as the sales channel on the order and on /orders/new.
const CHANNEL_OPTIONS = [
  ["online", "Online"],
  ["offline", "POS / Offline"],
] as const;

// B2B orders come from a sales order; everything else is a retail order.
const TYPE_OPTIONS = [
  ["retail", "Website (retail)"],
  ["b2b", "B2B"],
] as const;

const labelOf = (opts: ReadonlyArray<readonly [string, string]>, v: string) => opts.find(([k]) => k === v)?.[1] ?? v;
const withAny = (any: string, opts: ReadonlyArray<readonly [string, string]>) => [{ value: "any", label: any }, ...opts.map(([value, label]) => ({ value, label }))];
const PAYMENT_SELECT = withAny("Payment: any", PAYMENT_OPTIONS);
const FULFILLMENT_SELECT = withAny("Fulfillment: any", FULFILLMENT_OPTIONS);
const STATUS_SELECT = withAny("Status: any", STATUS_OPTIONS);
const CHANNEL_SELECT = withAny("Channel: all", CHANNEL_OPTIONS);
const TYPE_SELECT = withAny("Orders: all", TYPE_OPTIONS);

export interface OrdersSearch {
  view: SavedView;
  q?: string | undefined;
  pay?: string | undefined;
  ful?: string | undefined;
  st?: string | undefined;
  src?: string | undefined;
  type?: string | undefined;
  cod?: true | undefined;
  from?: string | undefined;
  to?: string | undefined;
  sort: Sort;
  page: number;
  size: number;
}

/** Coerces whatever is in the address bar into a valid state (bad values fall back to defaults). */
export function parseOrdersSearch(raw: Record<string, unknown>): OrdersSearch {
  return {
    view: oneOf(raw["view"], VIEWS.map((v) => v.id)) ?? "all",
    q: text(raw["q"]),
    pay: oneOf(raw["pay"], PAYMENT_OPTIONS.map(([k]) => k)),
    ful: oneOf(raw["ful"], FULFILLMENT_OPTIONS.map(([k]) => k)),
    st: oneOf(raw["st"], STATUS_OPTIONS.map(([k]) => k)),
    src: oneOf(raw["src"], CHANNEL_OPTIONS.map(([k]) => k)),
    type: oneOf(raw["type"], TYPE_OPTIONS.map(([k]) => k)),
    cod: flag(raw["cod"]),
    from: day(raw["from"]),
    to: day(raw["to"]),
    sort: oneOf(raw["sort"], SORTS.map((s) => s.id)) ?? "placed_desc",
    ...parsePaging(raw),
  };
}

/** The API request for a given URL state (also the query key, so it is exported for tests). */
export function ordersListInput(s: OrdersSearch, paging: { limit: number; offset: number } = { limit: s.size, offset: (s.page - 1) * s.size }) {
  return {
    view: s.view,
    sort: s.sort,
    ...(s.q ? { search: s.q } : {}),
    ...(s.st ? { status: s.st } : {}),
    ...(s.pay ? { paymentStatus: s.pay } : {}),
    ...(s.ful ? { fulfillmentStatus: s.ful } : {}),
    ...(s.src ? { channel: s.src as "online" | "offline" } : {}),
    ...(s.type ? { orderType: s.type as "retail" | "b2b" } : {}),
    ...(s.cod ? { cod: true } : {}),
    ...(s.from ? { placedFrom: dayStartIso(s.from) } : {}),
    ...(s.to ? { placedTo: dayAfterIso(s.to) } : {}),
    ...paging,
  };
}

type OrderRow = Awaited<ReturnType<typeof client.admin.orders.list>>["items"][number];

function OrderStatsStrip() {
  const storeCurrency = useStoreCurrency();
  const stats = useQuery(orpc.admin.orders.stats.queryOptions());
  if (stats.isLoading) {
    return (
      <div className="hidden gap-3 sm:gap-4 md:grid md:grid-cols-2 lg:grid-cols-5">
        <MetricCardSkeleton />
        <MetricCardSkeleton />
        <MetricCardSkeleton />
        <MetricCardSkeleton />
        <MetricCardSkeleton />
      </div>
    );
  }
  const data = stats.data ?? { totalOrders: 0, openOrders: 0, paidOrders: 0, totalRevenue: 0, avgOrderValue: 0 };
  return (
    <div className="hidden gap-3 sm:gap-4 md:grid md:grid-cols-2 lg:grid-cols-5">
      <MetricCard label="Total orders" value={data.totalOrders.toLocaleString("en-IN")} icon={ShoppingBag} />
      <MetricCard label="Open orders" value={data.openOrders.toLocaleString("en-IN")} icon={Clock} />
      <MetricCard label="Paid orders" value={data.paidOrders.toLocaleString("en-IN")} icon={PackageCheck} />
      <MetricCard label="Paid revenue" value={money(data.totalRevenue, storeCurrency)} icon={IndianRupee} />
      <MetricCard label="Average order value" value={money(data.avgOrderValue, storeCurrency)} icon={TrendingUp} />
    </div>
  );
}

export const Route = createFileRoute("/_store/orders")({
  validateSearch: (raw: Record<string, unknown>): Partial<OrdersSearch> =>
    compactSearch(parseOrdersSearch(raw), { view: "all", sort: "placed_desc", page: 1, size: 25 }),
  pendingComponent: () => (
    <PageSkeleton>
      <div className="hidden gap-3 sm:gap-4 md:grid md:grid-cols-2 lg:grid-cols-5">
        <MetricCardSkeleton />
        <MetricCardSkeleton />
        <MetricCardSkeleton />
        <MetricCardSkeleton />
        <MetricCardSkeleton />
      </div>
      <TableSkeleton rows={10} columns={6} />
    </PageSkeleton>
  ),
  component: OrdersPage,
});

// ---------------------------------------------------------------------------------------------------------------
// Actions on orders (single and bulk share one runner)
// ---------------------------------------------------------------------------------------------------------------

type ActionKind = "confirm" | "ship" | "deliver" | "invoice" | "cancel";
type AskKind = "ship" | "deliver" | "cancel";

// The order lifecycle is hand-run: confirm, then mark shipped, then mark delivered (which also collects COD cash).
const OPEN_STATES = ["pending", "confirmed", "processing", "partially_fulfilled"];
const ACTIONS: Record<ActionKind, { verb: string; done: string; eligible: (o: OrderRow) => boolean; run: (o: OrderRow, extra?: unknown) => Promise<unknown> }> = {
  confirm: {
    verb: "Confirming",
    done: "confirmed",
    eligible: (o) => o.status === "pending",
    run: (o) => client.admin.orders.confirm({ id: o.id }),
  },
  ship: {
    verb: "Marking shipped",
    done: "marked shipped",
    eligible: (o) => OPEN_STATES.includes(o.status),
    run: (o, extra) => {
      const { carrier, awb } = (typeof extra === "object" && extra ? extra : {}) as { carrier?: string; awb?: string };
      return client.admin.orders.advance({ id: o.id, to: "shipped", carrier, awb });
    },
  },
  deliver: {
    verb: "Marking delivered",
    done: "marked delivered",
    eligible: (o) => [...OPEN_STATES, "fulfilled"].includes(o.status),
    run: (o) => client.admin.orders.advance({ id: o.id, to: "delivered" }),
  },
  invoice: {
    verb: "Creating invoices for",
    done: "invoiced",
    eligible: (o) => o.status !== "cancelled",
    run: (o) => client.admin.orders.createInvoice({ id: o.id }),
  },
  cancel: {
    verb: "Cancelling",
    done: "cancelled",
    eligible: (o) => o.status !== "cancelled" && o.fulfillmentStatus !== "delivered",
    run: (o, reason) => client.admin.orders.cancel({ id: o.id, reason: typeof reason === "string" && reason.trim() ? reason.trim() : "Cancelled by store staff" }),
  },
};

const ASK_COPY: Record<AskKind, { title: string; description: string; confirm: string }> = {
  ship: { title: "Mark as shipped", description: "The order moves to shipped. Customers are notified if emails are set up.", confirm: "Mark shipped" },
  deliver: { title: "Mark as delivered", description: "The order moves to delivered, and cash on delivery orders are marked as collected.", confirm: "Mark delivered" },
  cancel: { title: "Cancel", description: "This stops fulfillment and releases reserved stock. It cannot be undone.", confirm: "Cancel" },
};

const EXPORT_HEADER = ["Order ID", "Invoice no.", "Placed at", "Customer name", "Customer email", "Phone", "Order status", "Payment", "Fulfillment", "Items", "Total", "Currency", "Base Total", "Base Currency"];
const exportRow = (o: OrderRow) => [
  o.number,
  o.invoiceNumber ?? "",
  new Date(o.placedAt).toISOString(),
  o.customerName ?? "",
  o.customerEmail,
  o.customerPhone,
  o.status,
  o.paymentStatus,
  o.fulfillmentStatus,
  o.itemsCount,
  (o.grandTotal / 100).toFixed(2),
  o.currency ?? "INR",
  o.baseGrandTotal != null ? (o.baseGrandTotal / 100).toFixed(2) : "",
  o.baseCurrency ?? "",
];
const stamp = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------------------------------------------

export function OrdersPage() {
  const isMobile = useIsMobile();
  const canCreate = useAccess().can("orders.write");
  const storeCurrency = useStoreCurrency();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [s, update] = useUrlTableState(parseOrdersSearch);
  const bulk = useBulkRunner();
  const setFilter = (patch: Record<string, unknown>) => update({ ...patch, page: undefined });

  const go = (orderId: string) => void navigate({ to: "/orders/$orderId", params: { orderId } });

  const [searchText, setSearchText] = useDebouncedValue(s.q ?? "", (v) => update({ q: v.trim() || undefined, page: undefined }));

  const list = useQuery({ ...orpc.admin.orders.list.queryOptions({ input: ordersListInput(s) }), placeholderData: keepPreviousData });
  const rows = useMemo(() => list.data?.items ?? [], [list.data]);
  const total = list.data?.total ?? 0;

  const hasFilters = Boolean(s.q || s.pay || s.ful || s.st || s.src || s.type || s.cod || s.from || s.to);
  const activeFilterCount = [s.pay, s.ful, s.st, s.src, s.type, s.cod, s.from || s.to].filter(Boolean).length;
  const clearFilters = () => {
    setSearchText("");
    update({ q: undefined, pay: undefined, ful: undefined, st: undefined, src: undefined, type: undefined, cod: undefined, from: undefined, to: undefined, page: undefined });
  };

  const sel = useTableSelection({
    rows,
    getId: (o: OrderRow) => o.id,
    total,
    resetKey: JSON.stringify([s.view, s.q, s.pay, s.ful, s.st, s.src, s.type, s.cod, s.from, s.to]),
  });

  const routeContext = useRouteContext({ strict: false }) as
    | { store?: { permissions?: string[]; role?: string } }
    | undefined;
  const canDeleteOrders = (routeContext?.store?.permissions ?? []).includes("orders.delete");

  const [confirm, setConfirm] = useState<{ kind: AskKind; orders: OrderRow[] } | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [shipCarrier, setShipCarrier] = useState("");
  const [shipAwb, setShipAwb] = useState("");

  const [deleteConfirm, setDeleteConfirm] = useState<OrderRow[] | null>(null);
  const [deleteTypedText, setDeleteTypedText] = useState("");
  const [deletePending, setDeletePending] = useState(false);

  async function handleArchive(orders: OrderRow[]) {
    if (orders.length === 0) return;
    try {
      const res = await client.admin.orders.archive({ ids: orders.map((o) => o.id) });
      const succeeded = res.results.filter((r) => r.ok);
      const skipped = res.results.filter((r) => !r.ok);
      const succeededIds = new Set(succeeded.map((r) => r.id));
      sel.release(succeededIds);
      void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.key() });

      if (succeeded.length > 0 && skipped.length === 0) {
        toast.success(`${succeeded.length} order${succeeded.length === 1 ? "" : "s"} archived.`);
      } else if (succeeded.length === 0 && skipped.length > 0) {
        const first = skipped[0];
        const num = first ? orders.find((o) => o.id === first.id)?.number ?? first.id : "";
        toast.error(`Could not archive order${orders.length === 1 ? "" : "s"}. ${num}: ${first?.reason ?? "Ineligible"}`);
      } else {
        const first = skipped[0];
        const num = first ? orders.find((o) => o.id === first.id)?.number ?? first.id : "";
        toast.info(`${succeeded.length} archived, ${skipped.length} skipped. ${num}: ${first?.reason ?? "still open"}`);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function handleUnarchive(orders: OrderRow[]) {
    if (orders.length === 0) return;
    try {
      const res = await client.admin.orders.unarchive({ ids: orders.map((o) => o.id) });
      const succeeded = res.results.filter((r) => r.ok);
      const skipped = res.results.filter((r) => !r.ok);
      const succeededIds = new Set(succeeded.map((r) => r.id));
      sel.release(succeededIds);
      void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.key() });

      if (succeeded.length > 0 && skipped.length === 0) {
        toast.success(`${succeeded.length} order${succeeded.length === 1 ? "" : "s"} unarchived.`);
      } else if (succeeded.length === 0 && skipped.length > 0) {
        const first = skipped[0];
        const num = first ? orders.find((o) => o.id === first.id)?.number ?? first.id : "";
        toast.error(`Could not unarchive order${orders.length === 1 ? "" : "s"}. ${num}: ${first?.reason ?? "Ineligible"}`);
      } else {
        const first = skipped[0];
        const num = first ? orders.find((o) => o.id === first.id)?.number ?? first.id : "";
        toast.info(`${succeeded.length} unarchived, ${skipped.length} skipped. ${num}: ${first?.reason ?? "ineligible"}`);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  function askDelete(orders: OrderRow[]) {
    setDeleteTypedText("");
    setDeleteConfirm(orders);
  }

  async function handleDelete(orders: OrderRow[]) {
    if (orders.length === 0) return;
    setDeletePending(true);
    try {
      const res = await client.admin.orders.delete({ ids: orders.map((o) => o.id) });
      const succeeded = res.results.filter((r) => r.ok);
      const skipped = res.results.filter((r) => !r.ok);
      const succeededIds = new Set(succeeded.map((r) => r.id));
      sel.release(succeededIds);
      void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.key() });
      setDeleteConfirm(null);

      if (succeeded.length > 0 && skipped.length === 0) {
        toast.success(`${succeeded.length} order${succeeded.length === 1 ? "" : "s"} permanently deleted.`);
      } else if (succeeded.length === 0 && skipped.length > 0) {
        const first = skipped[0];
        const num = first ? orders.find((o) => o.id === first.id)?.number ?? first.id : "";
        toast.error(`Could not delete order${orders.length === 1 ? "" : "s"}. ${num}: ${first?.reason ?? "Ineligible"}`);
      } else {
        const first = skipped[0];
        const num = first ? orders.find((o) => o.id === first.id)?.number ?? first.id : "";
        toast.info(`${succeeded.length} deleted, ${skipped.length} skipped. ${num}: ${first?.reason ?? "ineligible"}`);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDeletePending(false);
    }
  }

  const runAction = (kind: ActionKind, orders: OrderRow[], extra?: unknown) =>
    bulk.run({
      rows: orders,
      getId: (o) => o.id,
      getLabel: (o) => o.number,
      verb: ACTIONS[kind].verb,
      done: ACTIONS[kind].done,
      noun: "order",
      eligible: ACTIONS[kind].eligible,
      action: (o) => ACTIONS[kind].run(o, extra),
      onFinished: (ok) => {
        sel.release(ok);
        void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.key() });
      },
    });

  async function exportOrders(source: "selection" | "matching") {
    try {
      if (source === "selection" && !sel.allResults) {
        downloadCsv(`orders-${stamp()}.csv`, toCsv(EXPORT_HEADER, sel.picked.map(exportRow)));
        toast.success(`Exported ${sel.picked.length} order${sel.picked.length === 1 ? "" : "s"}.`);
        return;
      }
      const { rows: all, total: count } = await fetchAllPages((offset, limit) => client.admin.orders.list(ordersListInput(s, { limit, offset })), {
        onProgress: (done, of) => bulk.setProgress({ label: "Exporting orders", done, total: of }),
      });
      downloadCsv(`orders-${stamp()}.csv`, toCsv(EXPORT_HEADER, all.map(exportRow)));
      toast.success(all.length < count ? `Exported the first ${all.length.toLocaleString("en-IN")} of ${count.toLocaleString("en-IN")} orders.` : `Exported ${all.length.toLocaleString("en-IN")} orders.`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      bulk.setProgress(null);
    }
  }

  function ask(kind: AskKind, orders: OrderRow[]) {
    setCancelReason("");
    setShipCarrier("");
    setShipAwb("");
    setConfirm({ kind, orders });
  }

  // ----- columns -----
  const columns: Column<OrderRow>[] = [
    {
      id: "number",
      header: "Order ID",
      className: "font-medium text-foreground",
      cell: (o) => (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          {o.number}
          {o.isB2b ? <Badge variant="secondary">B2B</Badge> : null}
        </span>
      ),
    },
    {
      id: "date",
      header: "Date",
      sort: { asc: "placed_asc", desc: "placed_desc" },
      optional: true,
      className: "text-muted-foreground",
      cell: (o) => {
        const at = new Date(o.placedAt);
        // Back-dated orders can be from an earlier year, so say which.
        const year = at.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" as const };
        return at.toLocaleString("en-IN", { day: "2-digit", month: "short", ...year, hour: "numeric", minute: "2-digit" });
      },
    },
    {
      id: "products",
      header: "Products",
      cell: (o) => {
        if (!o.firstItemTitle) return <span className="text-muted-foreground">—</span>;
        const extra = o.itemsCount > 1 ? ` +${o.itemsCount - 1} more` : "";
        return (
          <div className="flex max-w-56 flex-col gap-0.5">
            <span className="truncate text-foreground" title={`${o.firstItemTitle}${extra}`}>
              {o.firstItemTitle}
              {extra && <span className="text-muted-foreground">{extra}</span>}
            </span>
            {o.shipsOn && (
              <span className="inline-flex w-fit items-center rounded bg-warning-soft px-1 py-0.25 text-[10px] font-medium text-warning">
                Pre-order · ships {new Date(o.shipsOn).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: "customer",
      header: "Customer",
      cell: (o) => <span className="block max-w-56 truncate font-medium text-foreground">{o.customerName || o.customerEmail}</span>,
    },
    { id: "phone", header: "Phone", optional: true, defaultHidden: true, className: "text-muted-foreground", cell: (o) => o.customerPhone },
    { id: "status", header: "Status", optional: true, defaultHidden: true, cell: (o) => <StatusBadge status={o.status} /> },
    { id: "payment", header: "Payment", cell: (o) => <StatusBadge status={o.paymentStatus} /> },
    { id: "fulfillment", header: "Fulfillment", cell: (o) => <StatusBadge status={o.fulfillmentStatus} /> },
    { id: "items", header: "Items", optional: true, className: "text-muted-foreground", cell: (o) => o.itemsCount },
    { id: "type", header: "Order type", optional: true, className: "text-muted-foreground", cell: (o) => (o.isB2b ? "B2B" : "Retail") },
    {
      id: "total",
      header: "Total",
      sort: { asc: "total_asc", desc: "total_desc" },
      className: "text-right font-medium text-foreground",
      cell: (o) => {
        const orderCurrency = o.currency ?? storeCurrency;
        const diffFromBase = o.baseGrandTotal != null && o.baseCurrency && orderCurrency !== o.baseCurrency;
        return (
          <div className="flex flex-col items-end">
            <span>{money(o.grandTotal, orderCurrency)}</span>
            {diffFromBase && o.baseGrandTotal != null && o.baseCurrency ? (
              <span className="text-[11px] font-normal text-muted-foreground">
                (~{money(o.baseGrandTotal, o.baseCurrency)})
              </span>
            ) : null}
          </div>
        );
      },
    },
  ];
  const visibility = useColumnVisibility("orders", columns);
  const shown = columns.filter((c) => !c.optional || visibility.isVisible(c.id));

  // ----- filter chips -----
  const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  const chips: FilterChip[] = [
    ...(s.q ? [{ key: "q", label: `Search: ${s.q}`, onRemove: () => { setSearchText(""); setFilter({ q: undefined }); } }] : []),
    ...(s.pay ? [{ key: "pay", label: `Payment: ${labelOf(PAYMENT_OPTIONS, s.pay)}`, onRemove: () => setFilter({ pay: undefined }) }] : []),
    ...(s.ful ? [{ key: "ful", label: `Fulfillment: ${labelOf(FULFILLMENT_OPTIONS, s.ful)}`, onRemove: () => setFilter({ ful: undefined }) }] : []),
    ...(s.st ? [{ key: "st", label: `Status: ${labelOf(STATUS_OPTIONS, s.st)}`, onRemove: () => setFilter({ st: undefined }) }] : []),
    ...(s.src ? [{ key: "src", label: `Channel: ${labelOf(CHANNEL_OPTIONS, s.src)}`, onRemove: () => setFilter({ src: undefined }) }] : []),
    ...(s.type ? [{ key: "type", label: `Orders: ${labelOf(TYPE_OPTIONS, s.type)}`, onRemove: () => setFilter({ type: undefined }) }] : []),
    ...(s.cod ? [{ key: "cod", label: "COD only", onRemove: () => setFilter({ cod: undefined }) }] : []),
    ...(s.from || s.to
      ? [{ key: "placed", label: `Placed: ${s.from ? fmtDay(s.from) : "…"} – ${s.to ? fmtDay(s.to) : "…"}`, onRemove: () => setFilter({ from: undefined, to: undefined }) }]
      : []),
  ];

  /** The filter controls: inline on tablet/desktop, stacked in the Filters sidebar on phones. */
  const filterControls = (
    <>
      <SimpleSelect ariaLabel="Order type" className="w-full md:w-auto md:min-w-32" value={s.type ?? "any"} options={TYPE_SELECT} onChange={(v) => setFilter({ type: v === "any" ? undefined : v })} />
      <SimpleSelect ariaLabel="Payment status" className="w-full md:w-auto md:min-w-32" value={s.pay ?? "any"} options={PAYMENT_SELECT} onChange={(v) => setFilter({ pay: v === "any" ? undefined : v })} />
      <SimpleSelect ariaLabel="Fulfillment status" className="w-full md:w-auto md:min-w-36" value={s.ful ?? "any"} options={FULFILLMENT_SELECT} onChange={(v) => setFilter({ ful: v === "any" ? undefined : v })} />
      <SimpleSelect ariaLabel="Order status" className="w-full md:w-auto md:min-w-32" value={s.st ?? "any"} options={STATUS_SELECT} onChange={(v) => setFilter({ st: v === "any" ? undefined : v })} />
      <SimpleSelect ariaLabel="Channel" className="w-full md:w-auto md:min-w-32" value={s.src ?? "any"} options={CHANNEL_SELECT} onChange={(v) => setFilter({ src: v === "any" ? undefined : v })} />
      <Button variant={s.cod ? "default" : "outline"} size="sm" className="justify-start md:justify-center" aria-pressed={Boolean(s.cod)} onClick={() => setFilter({ cod: s.cod ? undefined : true })}>
        COD only
      </Button>
      <DateRangePicker className="w-full justify-start md:w-auto" emptyLabel="Placed: any date" from={s.from} to={s.to} onChange={(from, to) => setFilter({ from, to })} />
    </>
  );

  const rowMenu = (o: OrderRow) => (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`Actions for ${o.number}`} />}>
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem onClick={() => go(o.id)}>
          <ExternalLink /> Open order
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            void navigator.clipboard.writeText(o.number);
            toast.success(`Copied ${o.number}`);
          }}
        >
          <Copy /> Copy order ID
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!ACTIONS.confirm.eligible(o) || bulk.busy} onClick={() => void runAction("confirm", [o])}>
          <CheckCircle2 /> Confirm order
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!ACTIONS.ship.eligible(o) || bulk.busy} onClick={() => ask("ship", [o])}>
          <Truck /> Mark shipped
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!ACTIONS.deliver.eligible(o) || bulk.busy} onClick={() => ask("deliver", [o])}>
          <PackageCheck /> Mark delivered
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!ACTIONS.invoice.eligible(o) || bulk.busy} onClick={() => void runAction("invoice", [o])}>
          <FileText /> Invoice
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" disabled={!ACTIONS.cancel.eligible(o) || bulk.busy} onClick={() => ask("cancel", [o])}>
          <XCircle /> Cancel order
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {o.archivedAt ? (
          <DropdownMenuItem disabled={bulk.busy} onClick={() => void handleUnarchive([o])}>
            <ArchiveRestore /> Unarchive order
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem disabled={bulk.busy} onClick={() => void handleArchive([o])}>
            <Archive /> Archive order
          </DropdownMenuItem>
        )}
        {Boolean(o.archivedAt) && canDeleteOrders ? (
          <DropdownMenuItem
            variant="destructive"
            disabled={bulk.busy}
            onClick={() => askDelete([o])}
          >
            <Trash2 /> Delete order
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const empty =
    hasFilters || s.view !== "all" ? (
      <div className="grid justify-items-center gap-1">
        <p className="text-sm font-medium text-foreground">No orders match</p>
        <p className="text-muted-foreground">Try a different search or remove some filters.</p>
        {hasFilters ? (
          <Button variant="outline" size="sm" className="mt-2" onClick={clearFilters}>
            Clear filters
          </Button>
        ) : null}
      </div>
    ) : (
      <div className="grid justify-items-center gap-1">
        <p className="text-sm font-medium text-foreground">No orders yet</p>
        <p className="text-muted-foreground">Orders from your storefront will show up here.</p>
        {canCreate ? (
          <Button size="sm" className="mt-2" nativeButton={false} render={<Link to="/orders/new" />}>
            <Plus className="mr-1.5 size-3.5" aria-hidden /> Create order
          </Button>
        ) : null}
      </div>
    );

  const confirmOrders = confirm?.orders ?? [];
  const notEligible = confirm ? confirmOrders.filter((o) => !ACTIONS[confirm.kind].eligible(o)).length : 0;

  return (
    <PageContainer size="full">
      <div className="max-md:[&_h1]:text-center">
      <PageHeader
        title="Orders"
        {...(isMobile ? {} : { description: "Fulfill orders, track shipments, print invoices, process returns and refunds." })}
        aside={
          <div className="flex items-center gap-2 max-md:w-full">
            <Button className="max-md:hidden" variant="outline" size="sm" disabled={bulk.busy || total === 0} onClick={() => void exportOrders("matching")}>
              <Download className="mr-1.5 size-3.5" aria-hidden />
              Export CSV
            </Button>
            {canCreate ? (
              <Button className="max-md:min-h-9 max-md:w-full max-md:text-[13px]" size="sm" nativeButton={false} render={<Link to="/orders/new" />}>
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                Create order
              </Button>
            ) : null}
          </div>
        }
      />
      </div>

      <OrderStatsStrip />

      <ScrollTabs value={s.view} onChange={(v) => setFilter({ view: v === "all" ? undefined : v })} tabs={VIEWS} />

      <PageSection>
        <div className="grid grid-cols-1 gap-3">
          <div className="min-w-0 max-md:[&_button]:h-8 max-md:[&_button]:text-[13px]">
          <TableToolbar
            searchLabel="Search orders"
            searchPlaceholder="Search ID, invoice, customer"
            searchText={searchText}
            onSearchText={setSearchText}
            filters={filterControls}
            activeFilterCount={activeFilterCount}
            hasFilters={hasFilters}
            onClearFilters={clearFilters}
            resultCount={total}
            noun="orders"
            sortOptions={SORTS}
            sort={s.sort}
            defaultSort="placed_desc"
            onSort={(v) => setFilter({ sort: v })}
            trailing={<ColumnsMenu columns={columns} isVisible={visibility.isVisible} onToggle={visibility.toggle} onReset={visibility.reset} />}
          />
          </div>

          <FilterChips chips={chips} onClear={clearFilters} />

          <BulkBar
            count={sel.count}
            noun="order"
            total={total}
            allResults={sel.allResults}
            pageFullySelected={sel.pageFullySelected}
            onSelectAllResults={sel.selectAllResults}
            onClear={sel.clear}
            note={sel.allResults ? "Order actions work on orders you tick yourself. Export covers every matching order." : undefined}
          >
            <Button variant="outline" size="sm" disabled={bulk.busy || sel.allResults} onClick={() => void runAction("confirm", sel.picked)}>
              <CheckCircle2 className="mr-1.5" /> Confirm
            </Button>
            <Button variant="outline" size="sm" disabled={bulk.busy || sel.allResults} onClick={() => ask("ship", sel.picked)}>
              <Truck className="mr-1.5" /> Mark shipped
            </Button>
            <Button variant="outline" size="sm" disabled={bulk.busy || sel.allResults} onClick={() => ask("deliver", sel.picked)}>
              <PackageCheck className="mr-1.5" /> Mark delivered
            </Button>
            <Button variant="outline" size="sm" disabled={bulk.busy || sel.allResults} onClick={() => void runAction("invoice", sel.picked)}>
              <FileText className="mr-1.5" /> Invoices
            </Button>
            {s.view === "archived" ? (
              <Button
                variant="outline"
                size="sm"
                disabled={bulk.busy || sel.count === 0}
                onClick={() => void handleUnarchive(sel.picked)}
              >
                <ArchiveRestore className="mr-1.5" /> Unarchive
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={bulk.busy || sel.count === 0}
                onClick={() => void handleArchive(sel.picked)}
              >
                <Archive className="mr-1.5" /> Archive
              </Button>
            )}
            {s.view === "archived" && canDeleteOrders ? (
              <Button
                variant="destructive"
                size="sm"
                disabled={bulk.busy || sel.count === 0}
                onClick={() => askDelete(sel.picked)}
              >
                <Trash2 className="mr-1.5" /> Delete
              </Button>
            ) : null}
            <Button variant="outline" size="sm" disabled={bulk.busy} onClick={() => void exportOrders("selection")}>
              <Download className="mr-1.5" /> Export CSV
            </Button>
            <Button variant="destructive" size="sm" disabled={bulk.busy || sel.allResults} onClick={() => ask("cancel", sel.picked)}>
              <XCircle className="mr-1.5" /> Cancel
            </Button>
            {bulk.progress ? (
              <span role="status" className="text-muted-foreground">
                {bulk.progress.label}… {bulk.progress.done}/{bulk.progress.total}
              </span>
            ) : null}
          </BulkBar>

          <DataTable
            columns={shown}
            rows={rows}
            getRowId={(o) => o.id}
            isLoading={list.isLoading}
            isFetching={list.isFetching}
            error={list.isError ? { message: errorMessage(list.error), onRetry: () => void list.refetch() } : null}
            empty={empty}
            selectedIds={sel.selectedIds}
            onToggleRow={sel.toggleRow}
            onTogglePage={sel.togglePage}
            sort={s.sort}
            onSortChange={(v) => setFilter({ sort: v === "placed_desc" ? undefined : v })}
            onRowClick={(o) => go(o.id)}
            rowActions={rowMenu}
            renderCard={(o, ctx) => {
              const orderCurrency = o.currency ?? storeCurrency;
              const diffFromBase = o.baseGrandTotal != null && o.baseCurrency && orderCurrency !== o.baseCurrency;
              return (
                <div className="flex items-start gap-3 p-3" onClick={() => go(o.id)}>
                  <div className="pt-0.5" onClick={(e) => e.stopPropagation()}>
                    <Checkbox aria-label={`Select ${o.number}`} checked={ctx.selected} onCheckedChange={() => ctx.toggle()} />
                  </div>
                  <div className="grid min-w-0 flex-1 grid-cols-1 gap-1.5 text-[12px]">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-1.5 font-medium text-foreground">
                        {o.number}
                        {o.isB2b ? <Badge variant="secondary">B2B</Badge> : null}
                      </span>
                      <span className="flex min-w-0 flex-wrap justify-end gap-1.5">
                        <StatusBadge status={o.paymentStatus} className={PHONE_TAG} />
                        <StatusBadge status={o.fulfillmentStatus} className={PHONE_TAG} />
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0 truncate text-foreground">{o.customerName || o.customerEmail || o.customerPhone}</span>
                      <span className="flex shrink-0 flex-col items-end">
                        <span className="font-medium text-foreground tabular-nums">{money(o.grandTotal, orderCurrency)}</span>
                        {diffFromBase && o.baseGrandTotal != null && o.baseCurrency ? (
                          <span className="text-[11px] text-muted-foreground">(~{money(o.baseGrandTotal, o.baseCurrency)})</span>
                        ) : null}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-muted-foreground">
                      <span>{new Date(o.placedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</span>
                      <span>
                        {o.itemsCount} {o.itemsCount === 1 ? "item" : "items"}
                      </span>
                    </div>
                  </div>
                </div>
              );
            }}
          />

          <Pagination
            page={s.page}
            pageSize={s.size}
            total={total}
            disabled={list.isFetching}
            loading={list.isLoading}
            onPageChange={(p) => update({ page: p === 1 ? undefined : p })}
            onPageSizeChange={(n) => update({ size: n === 25 ? undefined : n, page: undefined })}
          />
        </div>
      </PageSection>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`${confirm ? ASK_COPY[confirm.kind].title : ""} ${confirmOrders.length === 1 ? (confirmOrders[0]?.number ?? "order") : `${confirmOrders.length} orders`}?`}
        description={
          <>
            {confirm ? ASK_COPY[confirm.kind].description : ""}
            {notEligible > 0 ? ` ${notEligible} selected order${notEligible === 1 ? " is" : "s are"} not eligible and will be skipped.` : ""}
          </>
        }
        confirmLabel={`${confirm ? ASK_COPY[confirm.kind].confirm : ""} ${confirmOrders.length === 1 ? "order" : "orders"}`}
        destructive={confirm?.kind === "cancel"}
        onConfirm={() => {
          const c = confirm;
          setConfirm(null);
          if (c) {
            if (c.kind === "ship") {
              void runAction("ship", c.orders, { carrier: shipCarrier.trim() || undefined, awb: shipAwb.trim() || undefined });
            } else if (c.kind === "cancel") {
              void runAction("cancel", c.orders, cancelReason);
            } else {
              void runAction(c.kind, c.orders);
            }
          }
        }}
      >
        {confirm?.kind === "cancel" ? (
          <Input aria-label="Cancellation reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Reason (optional): Cancelled by store staff" />
        ) : null}
        {confirm?.kind === "ship" ? (
          <div className="grid gap-3 pt-2">
            <Field id="ship-carrier" label="Carrier">
              <Input
                id="ship-carrier"
                aria-label="Carrier"
                value={shipCarrier}
                onChange={(e) => setShipCarrier(e.target.value)}
                placeholder="e.g. Blue Dart, Delhivery, DTDC"
              />
            </Field>
            <Field id="ship-awb" label="Tracking number (AWB)">
              <Input
                id="ship-awb"
                aria-label="Tracking number (AWB)"
                value={shipAwb}
                onChange={(e) => setShipAwb(e.target.value)}
                placeholder="e.g. 1234567890"
              />
            </Field>
          </div>
        ) : null}
      </ConfirmDialog>

      {deleteConfirm && (() => {
        const singleOrder = deleteConfirm.length === 1 ? deleteConfirm[0] : null;
        const targetText = singleOrder ? singleOrder.number : "DELETE";
        return (
          <ConfirmDialog
            open={deleteConfirm !== null}
            onOpenChange={(open) => !open && setDeleteConfirm(null)}
            title={
              singleOrder
                ? `Delete order ${singleOrder.number}?`
                : `Delete ${deleteConfirm.length} orders?`
            }
            description={
              singleOrder
                ? `This permanently deletes ${singleOrder.number}${singleOrder.invoiceNumber ? ` and invoice ${singleOrder.invoiceNumber}` : ""}, with its payments, refunds, returns and shipments, and takes its sale out of your books. Costs you added stay in Expenses. It cannot be undone. Type "${singleOrder.number}" below to confirm.`
                : `This permanently deletes ${deleteConfirm.length} orders with their invoices, payments, refunds, returns and shipments, and takes their sales out of your books. Costs you added stay in Expenses. It cannot be undone. Type "DELETE" below to confirm.`
            }
            confirmLabel={singleOrder ? "Delete order" : `Delete ${deleteConfirm.length} orders`}
            confirmDisabled={deleteTypedText.trim() !== targetText}
            pending={deletePending}
            destructive
            onConfirm={() => void handleDelete(deleteConfirm)}
          >
            <div className="pt-2">
              <Input
                aria-label="Confirm deletion"
                placeholder={targetText}
                value={deleteTypedText}
                onChange={(e) => setDeleteTypedText(e.target.value)}
              />
            </div>
          </ConfirmDialog>
        );
      })()}
    </PageContainer>
  );
}
export default OrdersPage;
