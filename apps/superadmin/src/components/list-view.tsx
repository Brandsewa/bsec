/**
 * The one list screen of the Super Admin: tabs with counts, search, filters, removable chips, columns, row menu, pages, phone cards,
 * export, and loading, empty and error states (docs/SUPERADMIN-IMPROVEMENT-PLAN.md section 5). The view lives in the address, so it can
 * be shared. Searching, sorting and paging happen on the server; a page only describes its columns and filters.
 */
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Download } from "lucide-react";
import {
  BulkBar,
  Button,
  Checkbox,
  ColumnsMenu,
  DateRangePicker,
  EmptyState,
  FilterChips,
  Pagination,
  ScrollTabs,
  SharedDataTable,
  SimpleSelect,
  TableToolbar,
  day,
  dayAfterIso,
  dayStartIso,
  fetchAllPages,
  oneOf,
  parsePaging,
  text,
  toast,
  useColumnVisibility,
  useDebouncedValue,
  useTableSelection,
  useUrlTableState,
  type FilterChip,
  type SearchStateAdapter,
  type SharedColumn,
} from "@bs/ui";
import { downloadCsv } from "../lib/csv.ts";
import { RowCard } from "./parts.tsx";
import { messageOf } from "../lib/errors.ts";
import { fmtDate } from "../lib/format.ts";

/** Table state kept in the router's own search params. */
export const routerSearch: SearchStateAdapter = {
  useSearch: () => {
    const raw = useSearch({ strict: false }) as Record<string, unknown>;
    // The router reads ?q=1042 as a number; the table helpers expect text.
    return useMemo(() => Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typeof v === "number" ? String(v) : v])), [raw]);
  },
  useNavigate: () => {
    const navigate = useNavigate();
    return useCallback(
      (patch) =>
        void navigate({
          to: ".",
          search: ((prev: Record<string, unknown>) => Object.fromEntries(Object.entries({ ...prev, ...patch }).filter(([, v]) => v !== undefined && v !== "" && v !== false))) as never,
          replace: true,
        }),
      [navigate],
    );
  },
};

export type ListFilter =
  | { kind?: "select"; key: string; label: string; options: ReadonlyArray<readonly [value: string, label: string]>; /** The value is text the page chooses elsewhere, so any value is valid. */ open?: boolean }
  /** One date range, sent as `from` and `to`. */
  | { kind: "date"; label: string };

export interface ListPage<Row> {
  rows: Row[];
  total: number;
  counts?: Record<string, number>;
}

export interface ListViewProps<Row> {
  /** Names the saved columns and the query. */
  id: string;
  /** Singular, for example "store". */
  noun: string;
  nouns?: string;
  load: (input: Record<string, unknown>) => Promise<ListPage<Row>>;
  getRowId: (row: Row) => string;
  columns: SharedColumn<Row>[];
  tabs?: ReadonlyArray<{ id: string; label: string; /** Shown instead of the server's count. */ count?: number | undefined }>;
  searchLabel?: string;
  searchPlaceholder: string;
  filters?: readonly ListFilter[];
  /** Always sent, for example the store a list is limited to. */
  fixed?: Record<string, unknown>;
  sorts: ReadonlyArray<readonly [id: string, label: string]>;
  /** What a click on a row does. Give either this or `drawer`. */
  onOpen?: (row: Row) => void;
  /** A side drawer for the clicked row. It always shows the row as last loaded, so it follows changes. */
  drawer?: (row: Row, close: () => void) => ReactNode;
  rowActions?: (row: Row, open: () => void) => ReactNode;
  card: (row: Row) => { title: ReactNode; badge?: ReactNode; lines: ReactNode[] };
  empty: { title: string; description: string };
  exportAs?: { name: string; header: string[]; row: (row: Row) => (string | number | null | undefined)[] };
  /** Turns on tick boxes. Receives the ticked rows. */
  bulk?: (rows: Row[], done: () => void) => ReactNode;
  /** A line above the table, such as totals. */
  summary?: (page: ListPage<Row>) => ReactNode;
}

/** `name_asc` and `name_desc`, for a column the server can sort. */
export const sortKeys = (key: string) => ({ asc: `${key}_asc`, desc: `${key}_desc` });

const EXPORT_CAP = 5000;

export function ListView<Row>(props: ListViewProps<Row>) {
  const { id, noun, columns, tabs, filters = [], sorts, fixed, getRowId } = props;
  const nouns = props.nouns ?? `${noun}s`;
  const defaultSort = sorts[0]?.[0] ?? "";

  // A page writes its filters inline, so their identity changes on every render. As text they only change when their content does.
  const shape = JSON.stringify({ filters, tabs: (tabs ?? []).map((t) => t.id), sorts: sorts.map(([v]) => v) });
  const parse = useCallback(
    (raw: Record<string, unknown>) => {
      const of = JSON.parse(shape) as { filters: readonly ListFilter[]; tabs: string[]; sorts: string[] };
      const state: Record<string, string | undefined> = {};
      for (const f of of.filters) {
        if (f.kind === "date") {
          state["from"] = day(raw["from"]);
          state["to"] = day(raw["to"]);
        } else state[f.key] = f.open ? text(raw[f.key]) : oneOf(raw[f.key], f.options.map(([v]) => v));
      }
      return { q: text(raw["q"]), tab: oneOf(raw["tab"], of.tabs) ?? of.tabs[0], sort: oneOf(raw["sort"], of.sorts) ?? of.sorts[0] ?? "", filters: state, ...parsePaging(raw) };
    },
    [shape],
  );
  const [s, update] = useUrlTableState(parse, routerSearch);
  const patch = update as (p: Record<string, unknown>) => void;
  const change = (p: Record<string, unknown>) => patch({ ...p, page: undefined });
  const [searchText, setSearchText] = useDebouncedValue(s.q ?? "", (v) => change({ q: v.trim() || undefined }));

  const split = s.sort.lastIndexOf("_");
  const input = {
    ...fixed,
    ...(s.q ? { search: s.q.slice(0, 100) } : {}),
    ...(s.tab && s.tab !== "all" ? { tab: s.tab } : {}),
    ...(split > 0 ? { sort: s.sort.slice(0, split), dir: s.sort.slice(split + 1) } : {}),
    ...Object.fromEntries(Object.entries(s.filters).filter(([k, v]) => v && k !== "from" && k !== "to")),
    ...(s.filters["from"] ? { from: dayStartIso(s.filters["from"]) } : {}),
    ...(s.filters["to"] ? { to: dayAfterIso(s.filters["to"]) } : {}),
  };
  const list = useQuery({
    queryKey: ["platform", "list", id, input, s.page, s.size],
    queryFn: () => props.load({ ...input, page: s.page, pageSize: s.size }),
    placeholderData: keepPreviousData,
  });
  const rows = useMemo(() => list.data?.rows ?? [], [list.data]);
  const total = list.data?.total ?? 0;

  const sel = useTableSelection({ rows, getId: getRowId, total, resetKey: JSON.stringify(input) });
  const optional = useMemo(() => columns.filter((c) => c.optional).map((c) => ({ id: c.id, ...(c.defaultHidden ? { defaultHidden: true } : {}) })), [columns]);
  const cols = useColumnVisibility(`superadmin-${id}`, optional);
  const shown = columns.filter((c) => !c.optional || cols.isVisible(c.id));

  const chips: FilterChip[] = filters.flatMap((f): FilterChip[] => {
    if (f.kind === "date") {
      const { from, to } = s.filters;
      if (!from && !to) return [];
      return [{ key: "date", label: `${f.label}: ${from ? fmtDate(from) : "start"} to ${to ? fmtDate(to) : "now"}`, onRemove: () => change({ from: undefined, to: undefined }) }];
    }
    const v = s.filters[f.key];
    return v ? [{ key: f.key, label: `${f.label}: ${f.options.find(([o]) => o === v)?.[1] ?? v}`, onRemove: () => change({ [f.key]: undefined }) }] : [];
  });
  const clear = () => {
    setSearchText("");
    change({ q: undefined, from: undefined, to: undefined, ...Object.fromEntries(filters.flatMap((f) => (f.kind === "date" ? [] : [[f.key, undefined]]))) });
  };
  const filtered = Boolean(s.q) || chips.length > 0;

  const [exporting, setExporting] = useState(false);
  async function runExport() {
    const x = props.exportAs;
    if (!x) return;
    setExporting(true);
    try {
      const res = await fetchAllPages(async (offset, limit) => {
        const p = await props.load({ ...input, page: offset / limit + 1, pageSize: limit });
        return { items: p.rows, total: p.total };
      }, { cap: EXPORT_CAP });
      downloadCsv(`${x.name}-${new Date().toISOString().slice(0, 10)}.csv`, [x.header, ...res.rows.map(x.row)]);
      if (res.total > res.rows.length) toast.info(`Exported the first ${res.rows.length.toLocaleString("en-IN")} of ${res.total.toLocaleString("en-IN")}. Use filters to export the rest.`);
      else toast.success(`Exported ${res.rows.length.toLocaleString("en-IN")} ${res.rows.length === 1 ? noun : nouns}`);
    } catch (err) {
      toast.error(messageOf(err, "The export failed"));
    } finally {
      setExporting(false);
    }
  }

  const [picked, setPicked] = useState<Row | null>(null);
  const shownRow = picked ? (rows.find((r) => getRowId(r) === getRowId(picked)) ?? picked) : null;
  const open = props.drawer ? (row: Row) => setPicked(row) : props.onOpen;
  const actions = props.rowActions;
  const menu = actions ? (row: Row) => actions(row, () => open?.(row)) : undefined;
  return (
    <div className="grid grid-cols-1 gap-3">
      {tabs ? (
        <ScrollTabs
          value={s.tab ?? ""}
          onChange={(v) => change({ tab: v === tabs[0]?.id ? undefined : v })}
          tabs={tabs.map((t) => ({ id: t.id, label: t.label, count: t.count ?? list.data?.counts?.[t.id] }))}
        />
      ) : null}
      <TableToolbar
        collapseFilters
        searchLabel={props.searchLabel ?? `Search ${nouns}`}
        searchPlaceholder={props.searchPlaceholder}
        searchText={searchText}
        onSearchText={setSearchText}
        activeFilterCount={chips.length}
        hasFilters={filtered}
        onClearFilters={clear}
        resultCount={total}
        noun={total === 1 ? noun : nouns}
        sortOptions={sorts.map(([v, label]) => ({ id: v, label }))}
        sort={s.sort}
        defaultSort={defaultSort}
        onSort={(v) => change({ sort: v })}
        {...(filters.length
          ? {
              filters: filters.map((f) =>
                f.kind === "date" ? (
                  <DateRangePicker key="date" from={s.filters["from"]} to={s.filters["to"]} emptyLabel={f.label} className="w-full justify-start bg-card md:w-auto" onChange={(from, to) => change({ from, to })} />
                ) : (
                  <SimpleSelect
                    key={f.key}
                    ariaLabel={f.label}
                    className="w-full bg-card md:w-auto md:min-w-32"
                    value={s.filters[f.key] ?? "any"}
                    onChange={(v) => change({ [f.key]: v === "any" ? undefined : v })}
                    options={[{ value: "any", label: `${f.label}: any` }, ...f.options.map(([value, label]) => ({ value, label }))]}
                  />
                ),
              ),
            }
          : {})}
        trailing={
          <div className="flex items-center gap-2">
            {props.exportAs ? (
              <Button variant="outline" size="sm" className="bg-card" disabled={exporting || total === 0} onClick={() => void runExport()}>
                <Download className="mr-1.5 size-3.5" aria-hidden />
                {exporting ? "Exporting…" : "Export"}
              </Button>
            ) : null}
            <ColumnsMenu columns={columns} isVisible={cols.isVisible} onToggle={cols.toggle} onReset={cols.reset} />
          </div>
        }
      />
      <FilterChips chips={chips} onClear={clear} />
      {props.summary && list.data ? <div className="text-sm text-muted-foreground">{props.summary(list.data)}</div> : null}
      {props.bulk ? (
        <BulkBar count={sel.count} noun={noun} total={total} allResults={false} pageFullySelected={false} onSelectAllResults={() => undefined} onClear={sel.clear}>
          {props.bulk(sel.picked, sel.clear)}
        </BulkBar>
      ) : null}
      <SharedDataTable
        roomy
        columns={shown}
        rows={rows}
        getRowId={getRowId}
        isLoading={list.isLoading}
        isFetching={list.isFetching}
        error={list.error && !list.data ? { message: messageOf(list.error, "Check your connection and try again."), onRetry: () => void list.refetch() } : null}
        empty={
          filtered ? (
            <EmptyState title={`No ${nouns} match`} description="Try another search or remove a filter." action={<Button size="sm" variant="outline" className="bg-card" onClick={clear}>Clear filters</Button>} />
          ) : s.tab && s.tab !== tabs?.[0]?.id ? (
            <EmptyState title={`Nothing under ${tabs?.find((t) => t.id === s.tab)?.label ?? "this tab"}`} description={`There are no ${nouns} here right now.`} />
          ) : (
            <EmptyState title={props.empty.title} description={props.empty.description} />
          )
        }
        {...(props.bulk ? { selectedIds: sel.selectedIds, onToggleRow: sel.toggleRow, onTogglePage: sel.togglePage } : {})}
        sort={s.sort}
        onSortChange={(v) => change({ sort: v === defaultSort ? undefined : v })}
        {...(open ? { onRowClick: open } : {})}
        {...(menu ? { rowActions: menu } : {})}
        renderCard={(row, ctx) => (
          <RowCard
            content={props.card(row)}
            {...(open ? { onOpen: () => open(row) } : {})}
            before={props.bulk ? <Checkbox className="mt-1" aria-label="Select" checked={ctx.selected} onCheckedChange={ctx.toggle} /> : null}
            actions={menu?.(row)}
          />
        )}
      />
      <Pagination page={s.page} pageSize={s.size} total={total} disabled={list.isPlaceholderData} onPageChange={(p) => patch({ page: p === 1 ? undefined : p })} onPageSizeChange={(n) => change({ size: n === 25 ? undefined : n })} />
      {shownRow && props.drawer ? props.drawer(shownRow, () => setPicked(null)) : null}
    </div>
  );
}
