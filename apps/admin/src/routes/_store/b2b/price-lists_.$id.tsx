import { must } from "../../../components/b2b/b2b-parts.tsx";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronRight, Download, Upload } from "lucide-react";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, EmptyState, Field, FieldLabel, InfoTip, Input, PageContainer, PageHeader, PageSection, PageSkeleton, SectionCard, SimpleSelect, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, toast } from "@bs/ui";
import type { B2bPriceList, B2bPriceListItems } from "@bs/contracts";
import { useDebouncedValue } from "../../../components/data-table/use-table-state.ts";
import { fromMinor, LabeledInput, Pager, toCount, toMinor } from "../../../components/b2b/b2b-parts.tsx";
import { money } from "../../../components/order-parts.tsx";
import { priceCsv, priceRows } from "../../../lib/b2b-price-csv.ts";
import { downloadCsv, parseCsv } from "../../../lib/csv.ts";
import { useStoreCurrency } from "../../../lib/use-store-currency.ts";
import { useAccess } from "../../../lib/use-can.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { B2bPlanNotice } from "../../../components/b2b/plan-notice.tsx";
import { client, orpc } from "../../../lib/orpc.ts";

export const Route = createFileRoute("/_store/b2b/price-lists_/$id")({
  pendingComponent: () => <PageSkeleton />,
  component: PriceListPage,
});

const NONE = "none";
const PAGE = 50;
const onError = (e: unknown) => toast.error(errorMessage(e));

function PriceListPage() {
  const { id } = Route.useParams();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [text, setText] = useDebouncedValue("", (v) => {
    setPage(1);
    setQ(v.trim());
  });
  const lists = useQuery(orpc.admin.b2b.priceLists.list.queryOptions({}));
  const query = useQuery({ ...orpc.admin.b2b.priceLists.items.queryOptions({ input: { id, page, pageSize: PAGE, ...(q ? { q } : {}) } }), placeholderData: keepPreviousData });

  if (query.isLoading || lists.isLoading) return <PageSkeleton />;
  if (!query.data || !lists.data) {
    return (
      <PageContainer>
        <EmptyState icon={AlertTriangle} title="Could not load this price list" description={errorMessage(query.error ?? lists.error)} />
      </PageContainer>
    );
  }
  const data = query.data;

  return (
    <PageContainer size="full">
      <PageHeader title={data.list.name} description="Prices follow your store's tax setting (with or without GST), like product prices." aside={<span className="flex flex-wrap items-center gap-2"><PublishLink id={id} /><ImportExport id={id} name={data.list.name} /></span>} />
      <PageSection>
        <B2bPlanNotice />
        <ListRule list={data.list} lists={lists.data} />
        <SectionCard title="Item prices" description="Leave a field blank to use the list rule. Slabs are written as quantity:price, for example 10:90, 50:85.">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <Input type="search" aria-label="Search products" placeholder="Search by product or SKU" value={text} onChange={(e) => setText(e.target.value)} className="max-w-sm" />
            <Pager page={page} pageSize={PAGE} total={data.total} onPage={setPage} alwaysShow />
          </div>
          <Items key={`${page}:${q}:${query.dataUpdatedAt}`} id={id} items={data.items} />
          <div className="mt-3">
            <Pager page={page} pageSize={PAGE} total={data.total} onPage={setPage} />
          </div>
        </SectionCard>
      </PageSection>
    </PageContainer>
  );
}

function ListRule({ list, lists }: { list: B2bPriceListItems["list"]; lists: B2bPriceList[] }) {
  const { can } = useAccess();
  const queryClient = useQueryClient();
  const [name, setName] = useState(list.name);
  const [base, setBase] = useState(list.basePriceListId ?? NONE);
  const [direction, setDirection] = useState(list.method === "margin_mrp" ? "margin" : list.adjustmentBps > 0 ? "up" : "down");
  const margin = direction === "margin";
  const [percent, setPercent] = useState(String(Math.abs(list.adjustmentBps) / 100));
  const [minimum, setMinimum] = useState(fromMinor(list.minOrderValue));
  const save = useMutation({
    mutationFn: () => {
      const value = Number(percent || 0);
      if (!Number.isFinite(value) || value < 0) throw new Error("Enter the percentage as a number");
      const bps = Math.round(value * 100) * (direction === "up" ? 1 : -1);
      const minOrderValue = minimum.trim() ? toMinor(minimum) : null;
      if (minimum.trim() && minOrderValue === null) throw new Error("Enter the minimum order value as a number");
      return client.admin.b2b.priceLists.save({ id: list.id, name, basePriceListId: margin || base === NONE ? null : base, adjustmentBps: bps, method: margin ? "margin_mrp" : "percent", minOrderValue });
    },
    onSuccess: () => {
      toast.success("Price list saved");
      void queryClient.invalidateQueries({ queryKey: orpc.admin.b2b.key() });
    },
    onError,
  });

  return (
    <SectionCard title="List rule" description={margin ? "MRP is the product's compare-at price; a product without one is taken to sell at MRP. Applies where no price is set below." : "Applies to every product without its own price below."}>
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_10rem_7rem_11rem_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <LabeledInput label="Name" required value={name} onChange={setName} />
        <Field>
          <FieldLabel htmlFor="list-base">Based on</FieldLabel>
          {margin ? (
            <p id="list-base" className="py-2 text-sm text-muted-foreground">MRP (compare-at price)</p>
          ) : (
            <SimpleSelect id="list-base" value={base} onChange={setBase} options={[{ value: NONE, label: "Product prices" }, ...lists.filter((l) => l.id !== list.id).map((l) => ({ value: l.id, label: l.name }))]} />
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor="list-direction">Price is</FieldLabel>
          <SimpleSelect id="list-direction" value={direction} onChange={setDirection} options={[{ value: "down", label: "Lower by" }, { value: "up", label: "Higher by" }, { value: "margin", label: "Margin off MRP" }]} />
        </Field>
        <LabeledInput label="Percent" inputMode="decimal" value={percent} onChange={setPercent} />
        <LabeledInput label="Minimum order value" inputMode="decimal" placeholder="No minimum" value={minimum} onChange={setMinimum} />
        {can("products.write") ? <Button type="submit" className="self-end" disabled={save.isPending}>Save rule</Button> : null}
      </form>
    </SectionCard>
  );
}

function ImportExport({ id, name }: { id: string; name: string }) {
  const { can } = useAccess();
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<ReturnType<typeof priceRows> | null>(null);
  type Note = { row: number; sku: string; message: string };
  const [result, setResult] = useState<{ ready: number; errors: Note[]; warnings: Note[] } | null>(null);
  const [importing, setImporting] = useState(false);

  const exportAll = useMutation({
    mutationFn: async () => {
      const all: B2bPriceListItems["items"] = [];
      for (let page = 1; ; page++) {
        const res = await client.admin.b2b.priceLists.items({ id, page, pageSize: 500 });
        all.push(...res.items);
        if (page * 500 >= res.total) break;
      }
      downloadCsv(`${name.replace(/[^\w-]+/g, "-").toLowerCase()}-prices.csv`, priceCsv(all));
    },
    onError,
  });
  const run = useMutation({
    mutationFn: async (input: { rows: ReturnType<typeof priceRows>; apply: boolean }) => client.admin.b2b.priceLists.import({ id, rows: input.rows, apply: input.apply }),
    onSuccess: (res) => {
      if (res.applied) {
        toast.success(`${res.ready} prices imported`);
        setRows(null);
        setResult(null);
        setImporting(false);
        void queryClient.invalidateQueries({ queryKey: orpc.admin.b2b.key() });
      } else setResult(res);
    },
    onError,
  });

  async function pick(file: File | undefined) {
    setResult(null);
    setRows(null);
    if (!file) return;
    try {
      const parsed = priceRows(parseCsv(await file.text()));
      if (parsed.length === 0) throw new Error("The file has no rows");
      setRows(parsed);
      run.mutate({ rows: parsed, apply: false });
    } catch (e) {
      onError(e);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" disabled={exportAll.isPending} onClick={() => exportAll.mutate()}>
        <Download aria-hidden /> Export CSV
      </Button>
      {can("products.write") ? (
        <Button size="sm" variant="outline" onClick={() => setImporting(true)}>
          <Upload aria-hidden /> Import CSV
        </Button>
      ) : null}
      <Dialog open={importing} onOpenChange={(open) => { setImporting(open); if (!open) { setRows(null); setResult(null); } }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Import prices</DialogTitle>
            <DialogDescription>Export the list, edit it in Excel, save as CSV and import it. A column you delete is left as it is; a blank cell clears the setting. Nothing changes until you confirm.</DialogDescription>
          </DialogHeader>
          <input
            type="file"
            aria-label="Choose a CSV file"
            accept=".csv,text/csv"
            className="text-sm file:mr-3 file:rounded-md file:border file:border-border file:bg-muted file:px-3 file:py-1.5 file:text-sm"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {result ? (
            <div className="space-y-2 text-sm" aria-live="polite">
              <p>{result.ready} rows are ready. {result.errors.length > 0 ? "Fix these in the file and choose it again:" : ""}</p>
              {result.errors.length > 0 ? (
                <ul className="max-h-48 overflow-y-auto text-destructive">
                  {result.errors.map((e) => <li key={`${e.row}-${e.sku}`}>Row {e.row} ({e.sku || "no SKU"}): {e.message}</li>)}
                </ul>
              ) : (
                <>
                  {result.warnings.length > 0 ? (
                    <>
                      <p className="font-medium">Blank cells will remove settings from these rows:</p>
                      <ul className="max-h-48 overflow-y-auto">
                        {result.warnings.map((w) => <li key={`${w.row}-${w.sku}`}>Row {w.row} ({w.sku}) {w.message}</li>)}
                      </ul>
                    </>
                  ) : null}
                  <Button size="sm" disabled={run.isPending} onClick={() => rows && run.mutate({ rows, apply: true })}>Import {result.ready} rows</Button>
                </>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface Draft {
  fixed: string;
  min: string;
  step: string;
  hidden: boolean;
  ignoreStock: boolean;
  slabs: string;
  scheme: string;
}

const draftOf = (i: B2bPriceListItems["items"][number]): Draft => ({
  fixed: fromMinor(i.fixedPrice),
  min: String(i.minQty ?? ""),
  step: String(i.step ?? ""),
  hidden: i.hidden,
  ignoreStock: i.ignoreStock,
  slabs: i.breaks.map((b) => `${b.minQty}:${b.unitPrice / 100}`).join(", "),
  scheme: i.freeEvery ? `${i.freeEvery}+${i.freeQty}` : "",
});

/** "10:90, 50:85" to slabs; null when something does not read. */
function parseSlabs(value: string) {
  const parts = value.split(",").map((p) => p.trim()).filter(Boolean);
  const slabs = parts.map((p) => {
    const [quantity = "", price = ""] = p.split(":");
    const minQty = toCount(quantity);
    const unitPrice = toMinor(price);
    return minQty === null || unitPrice === null ? null : { minQty, unitPrice };
  });
  return slabs.every((s) => s !== null) ? slabs : null;
}

function Items({ id, items }: { id: string; items: B2bPriceListItems["items"] }) {
  const { can } = useAccess();
  const queryClient = useQueryClient();
  const currency = useStoreCurrency();
  const [edits, setEdits] = useState<Record<string, Draft>>({});
  // Products with variants start folded: one row each, so a long list stays easy to scan.
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (productId: string) => setOpen((all) => { const next = new Set(all); if (!next.delete(productId)) next.add(productId); return next; });
  const changed = Object.keys(edits).length;

  const save = useMutation({
    mutationFn: () => {
      const rows = Object.entries(edits).map(([variantId, d]) => {
        const item = must(items.find((i) => i.variantId === variantId));
        const name = `${item.productTitle} ${item.sku ?? ""}`;
        const breaks = parseSlabs(d.slabs);
        const fixedPrice = d.fixed.trim() ? toMinor(d.fixed) : null;
        const minQty = d.min.trim() ? toCount(d.min) : null;
        const step = d.step.trim() ? toCount(d.step) : null;
        if (!breaks || (d.fixed.trim() && fixedPrice === null) || (d.min.trim() && minQty === null) || (d.step.trim() && step === null)) throw new Error(`Check the numbers for ${name}`);
        const scheme = /^(\d+)\s*\+\s*(\d+)$/.exec(d.scheme.trim());
        if (d.scheme.trim() && !scheme) throw new Error(`Write the scheme for ${name} as 10+1`);
        return { variantId, fixedPrice, minQty, step, hidden: d.hidden, ignoreStock: d.ignoreStock, breaks, freeEvery: scheme ? Number(scheme[1]) : null, freeQty: scheme ? Number(scheme[2]) : null };
      });
      return client.admin.b2b.priceLists.saveItems({ id, items: rows });
    },
    onSuccess: ({ saved }) => {
      toast.success(`${saved} items saved`);
      setEdits({});
      void queryClient.invalidateQueries({ queryKey: orpc.admin.b2b.key() });
    },
    onError,
  });

  // One block per product, its variants together, in the order the server sent them.
  const groups = [...items.reduce((map, i) => map.set(i.productId, [...(map.get(i.productId) ?? []), i]), new Map<string, typeof items>()).values()];
  const priceRange = (values: number[]) => {
    const low = Math.min(...values);
    const high = Math.max(...values);
    return low === high ? money(low, currency) : `${money(low, currency)} – ${money(high, currency)}`;
  };
  const cells = (i: (typeof items)[number], name: string) => {
    const d = edits[i.variantId] ?? draftOf(i);
    const set = (patch: Partial<Draft>) => setEdits((all) => ({ ...all, [i.variantId]: { ...d, ...patch } }));
    return (
      <>
        <TableCell className="text-right tabular-nums">{money(i.basePrice, currency)}</TableCell>
        <TableCell className="text-right font-medium tabular-nums">{money(i.price, currency)}</TableCell>
        <TableCell><Input aria-label={`Fixed price of ${name}`} inputMode="decimal" className="w-full" value={d.fixed} onChange={(e) => set({ fixed: e.target.value })} /></TableCell>
        <TableCell><Input aria-label={`Minimum quantity of ${name}`} inputMode="numeric" className="w-full" value={d.min} onChange={(e) => set({ min: e.target.value })} /></TableCell>
        <TableCell><Input aria-label={`Quantity step of ${name}`} inputMode="numeric" className="w-full" value={d.step} onChange={(e) => set({ step: e.target.value })} /></TableCell>
        <TableCell><Input aria-label={`Quantity slabs of ${name}`} className="w-full" value={d.slabs} onChange={(e) => set({ slabs: e.target.value })} /></TableCell>
        <TableCell><Input aria-label={`Scheme of ${name}, for example 10+1`} className="w-full" placeholder="e.g. 10+1" value={d.scheme} onChange={(e) => set({ scheme: e.target.value })} /></TableCell>
        <TableCell className="text-center"><Checkbox aria-label={`Quantity override for ${name}: any quantity can be ordered`} checked={d.ignoreStock} onCheckedChange={(v) => set({ ignoreStock: v === true })} /></TableCell>
        <TableCell className="text-center"><Checkbox aria-label={`Hide ${name} from this list`} checked={d.hidden} onCheckedChange={(v) => set({ hidden: v === true })} /></TableCell>
      </>
    );
  };

  return (
    <>
      <Table className="w-full min-w-[80rem] table-fixed">
        <colgroup>
          <col />
          <col className="w-24" />
          <col className="w-32" />
          <col className="w-32" />
          <col className="w-28" />
          <col className="w-24" />
          <col className="w-44" />
          <col className="w-32" />
          <col className="w-36" />
          <col className="w-16" />
        </colgroup>
        <TableHeader>
          <TableRow>
            <TableHead className="whitespace-nowrap">Product</TableHead>
            <TableHead className="whitespace-nowrap text-right">Price</TableHead>
            <TableHead className="whitespace-nowrap text-right">On this list</TableHead>
            <TableHead className="whitespace-nowrap">Fixed price</TableHead>
            <TableHead className="whitespace-nowrap"><Head tip="The smallest quantity a buyer can order of this product. Leave blank for no minimum.">Minimum</Head></TableHead>
            <TableHead className="whitespace-nowrap"><Head tip="Quantities must go up in multiples of this number. A step of 6 allows 6, 12, 18 and so on. Leave blank to allow any quantity.">Step</Head></TableHead>
            <TableHead className="whitespace-nowrap"><Head tip="Cheaper prices for bigger orders, written as quantity:price and separated by commas. 10:90, 50:85 means 90 each from 10 units and 85 each from 50.">Qty slabs</Head></TableHead>
            <TableHead className="whitespace-nowrap"><Head tip="A free-goods scheme written as buy+free. 10+1 gives 1 free for every 10 bought. Leave blank for none.">Buy+free</Head></TableHead>
            <TableHead className="whitespace-nowrap"><Head tip="Tick to let buyers on this list order any quantity, whatever stock you hold. Stock is not checked, reserved or reduced for these products.">Qty override</Head></TableHead>
            <TableHead className="whitespace-nowrap text-center">Hide</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map((group) => {
            const first = must(group[0]);
            const title = first.productTitle;
            if (group.length === 1) {
              const variant = /^Default( Title)?$/.test(first.variantTitle) ? "" : first.variantTitle;
              return (
                <TableRow key={first.variantId}>
                  <TableCell className="max-w-0">
                    <span className="block truncate font-medium" title={title}>{title}</span>
                    {variant ? <span className="block truncate text-xs text-muted-foreground" title={variant}>{variant}</span> : null}
                  </TableCell>
                  {cells(first, `${title} ${variant}`.trim())}
                </TableRow>
              );
            }
            return (
              <Fragment key={first.productId}>
                <TableRow className="bg-muted/40">
                  <TableCell className="max-w-0">
                    <button type="button" className="flex w-full items-center gap-1.5 text-left" aria-expanded={open.has(first.productId)} onClick={() => toggle(first.productId)}>
                      {open.has(first.productId) ? <ChevronDown className="size-4 shrink-0" aria-hidden /> : <ChevronRight className="size-4 shrink-0" aria-hidden />}
                      <span className="min-w-0">
                        <span className="block truncate font-medium" title={title}>{title}</span>
                        <span className="block text-xs text-muted-foreground">
                          {group.length} variants{group.some((g) => edits[g.variantId]) ? `, ${group.filter((g) => edits[g.variantId]).length} changed` : ""}
                        </span>
                      </span>
                    </button>
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground tabular-nums">{priceRange(group.map((i) => i.basePrice))}</TableCell>
                  <TableCell className="text-right text-muted-foreground tabular-nums">{priceRange(group.map((i) => i.price))}</TableCell>
                  <TableCell colSpan={7} />
                </TableRow>
                {open.has(first.productId) ? group.map((i) => (
                  <TableRow key={i.variantId}>
                    <TableCell className="max-w-0 pl-9">
                      <span className="block truncate" title={i.variantTitle}>{i.variantTitle}</span>
                    </TableCell>
                    {cells(i, `${title} (${i.variantTitle})`)}
                  </TableRow>
                )) : null}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
      {items.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No products match.</p> : null}
      {can("products.write") && changed > 0 ? (
        <div className="mt-3 flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={() => setEdits({})}>Discard</Button>
          <Button disabled={save.isPending} onClick={() => save.mutate()}>Save {changed} changed</Button>
        </div>
      ) : null}
    </>
  );
}

/** A column title with a small (i) that explains the field. */
function Head({ tip, children }: { tip: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {children}
      <InfoTip>{tip}</InfoTip>
    </span>
  );
}

/** Shown only where the Marketplace app is on: the query is refused otherwise. */
function PublishLink({ id }: { id: string }) {
  const selling = useQuery({ ...orpc.admin.marketplace.selling.queryOptions(), retry: false });
  if (!selling.isSuccess) return null;
  return (
    <Button size="sm" variant="outline" nativeButton={false} render={<Link to="/apps/marketplace" search={{ tab: "selling", list: id }} />}>
      Publish to marketplace
    </Button>
  );
}
