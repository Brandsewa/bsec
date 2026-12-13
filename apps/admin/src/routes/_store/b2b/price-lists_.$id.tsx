import { must } from "../../../components/b2b/b2b-parts.tsx";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Download, Upload } from "lucide-react";
import { Button, buttonVariants, Checkbox, EmptyState, Field, FieldLabel, Input, PageContainer, PageHeader, PageSection, PageSkeleton, SectionCard, SimpleSelect, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, toast } from "@bs/ui";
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
    <PageContainer>
      <PageHeader title={data.list.name} description="Prices follow your store's tax setting (with or without GST), like product prices." />
      <PageSection>
        <B2bPlanNotice />
        <ListRule list={data.list} lists={lists.data} />
        <ImportExport id={id} name={data.list.name} />
        <SectionCard title="Item prices" description="Leave a field blank to use the list rule. Slabs are written as quantity:price, for example 10:90, 50:85.">
          <Input type="search" aria-label="Search products" placeholder="Search by product or SKU" value={text} onChange={(e) => setText(e.target.value)} className="mb-3 max-w-sm" />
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
  const save = useMutation({
    mutationFn: () => {
      const value = Number(percent || 0);
      if (!Number.isFinite(value) || value < 0) throw new Error("Enter the percentage as a number");
      const bps = Math.round(value * 100) * (direction === "up" ? 1 : -1);
      return client.admin.b2b.priceLists.save({ id: list.id, name, basePriceListId: margin || base === NONE ? null : base, adjustmentBps: bps, method: margin ? "margin_mrp" : "percent" });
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
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_10rem_8rem_auto]"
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
    <SectionCard title="Import and export" description="Export the list, edit it in Excel, save as CSV and import it. A column you delete is left as it is; a blank cell clears the setting. Nothing changes until you confirm.">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={exportAll.isPending} onClick={() => exportAll.mutate()}>
          <Download aria-hidden /> Export CSV
        </Button>
        {can("products.write") ? (
          <label className={buttonVariants({ variant: "outline" })}>
            <Upload aria-hidden /> Choose CSV to import
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                void pick(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        ) : null}
      </div>
      {result ? (
        <div className="mt-3 space-y-2 text-sm" aria-live="polite">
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
              <Button disabled={run.isPending} onClick={() => rows && run.mutate({ rows, apply: true })}>Import {result.ready} rows</Button>
            </>
          )}
        </div>
      ) : null}
    </SectionCard>
  );
}

interface Draft {
  fixed: string;
  min: string;
  step: string;
  hidden: boolean;
  slabs: string;
  scheme: string;
}

const draftOf = (i: B2bPriceListItems["items"][number]): Draft => ({
  fixed: fromMinor(i.fixedPrice),
  min: String(i.minQty ?? ""),
  step: String(i.step ?? ""),
  hidden: i.hidden,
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
        return { variantId, fixedPrice, minQty, step, hidden: d.hidden, breaks, freeEvery: scheme ? Number(scheme[1]) : null, freeQty: scheme ? Number(scheme[2]) : null };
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

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Product</TableHead>
            <TableHead className="text-right">Product price</TableHead>
            <TableHead className="text-right">On this list</TableHead>
            <TableHead>Fixed price</TableHead>
            <TableHead>Minimum</TableHead>
            <TableHead>Step</TableHead>
            <TableHead>Quantity slabs</TableHead>
            <TableHead>Scheme (buy+free)</TableHead>
            <TableHead>Hide</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((i) => {
            const d = edits[i.variantId] ?? draftOf(i);
            const set = (patch: Partial<Draft>) => setEdits((all) => ({ ...all, [i.variantId]: { ...d, ...patch } }));
            const name = `${i.productTitle}${i.variantTitle !== "Default Title" ? ` (${i.variantTitle})` : ""}`;
            return (
              <TableRow key={i.variantId}>
                <TableCell>{name}<span className="block font-mono text-xs text-muted-foreground">{i.sku}</span></TableCell>
                <TableCell className="text-right tabular-nums">{money(i.basePrice, currency)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{money(i.price, currency)}</TableCell>
                <TableCell><Input aria-label={`Fixed price of ${name}`} inputMode="decimal" className="w-24" value={d.fixed} onChange={(e) => set({ fixed: e.target.value })} /></TableCell>
                <TableCell><Input aria-label={`Minimum quantity of ${name}`} inputMode="numeric" className="w-20" value={d.min} onChange={(e) => set({ min: e.target.value })} /></TableCell>
                <TableCell><Input aria-label={`Quantity step of ${name}`} inputMode="numeric" className="w-20" value={d.step} onChange={(e) => set({ step: e.target.value })} /></TableCell>
                <TableCell><Input aria-label={`Quantity slabs of ${name}`} className="w-40" value={d.slabs} onChange={(e) => set({ slabs: e.target.value })} /></TableCell>
                <TableCell><Input aria-label={`Scheme of ${name}, for example 10+1`} className="w-20" placeholder="10+1" value={d.scheme} onChange={(e) => set({ scheme: e.target.value })} /></TableCell>
                <TableCell><Checkbox aria-label={`Hide ${name} from this list`} checked={d.hidden} onCheckedChange={(v) => set({ hidden: v === true })} /></TableCell>
              </TableRow>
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
