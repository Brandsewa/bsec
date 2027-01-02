import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button, Field, Input, SimpleSelect, TableSkeleton } from "@bs/ui";
import { orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { MODE_LABEL, rupees, sellerCode } from "./labels.ts";

const ALL = "all";

export function FindTab() {
  const [mode, setMode] = useState<"wholesale" | "private_label" | "dropship">("wholesale");
  const [category, setCategory] = useState(ALL);
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery(
    orpc.admin.marketplace.search.queryOptions({ input: { mode, page, ...(category === ALL ? {} : { category }), ...(q ? { q } : {}) }, placeholderData: keepPreviousData }),
  );
  const data = query.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  function submit(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    setQ(typed.trim());
  }

  return (
    <div className="grid gap-4">
      <search>
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3" aria-label="Search the marketplace">
          <fieldset className="flex flex-wrap gap-4 self-center text-sm text-foreground">
            <legend className="sr-only">Way of buying</legend>
            {(["wholesale", "private_label", "dropship"] as const).map((m) => (
              <label key={m} className="flex items-center gap-2">
                <input type="radio" name="mode" value={m} className="size-4 accent-brand" checked={mode === m} onChange={() => { setMode(m); setPage(1); }} />
                {MODE_LABEL[m]}
              </label>
            ))}
          </fieldset>
          <div className="w-56">
            <Field id="mk-category" label="Category">
              <SimpleSelect id="mk-category" value={category} onChange={(v) => { setCategory(v); setPage(1); }} options={[{ value: ALL, label: "All categories" }, ...(data?.categories ?? []).map((c) => ({ value: c.code, label: c.name }))]} />
            </Field>
          </div>
          <div className="min-w-56 flex-1">
            <Field id="mk-q" label="Product or seller">
              <Input id="mk-q" name="q" type="search" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={100} />
            </Field>
          </div>
          <Button type="submit" size="sm">Search</Button>
        </form>
      </search>

      {query.isPending ? <TableSkeleton rows={4} columns={4} /> : null}
      {query.isError ? <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p> : null}
      {data && data.items.length === 0 ? <p className="rounded-(--radius-card) border border-border-soft bg-card p-6 text-sm text-muted-foreground">Nothing found. Try another category or way of buying.</p> : null}
      {data && data.items.length > 0 ? (
        <>
          <p className="text-sm text-muted-foreground" role="status">{data.total} {data.total === 1 ? "product" : "products"}</p>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,10rem),1fr))] gap-4">
            {data.items.map((p) => (
              <li key={`${p.listingId}:${p.productId}`} className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
                {p.imageUrl ? <img src={p.imageUrl} alt="" loading="lazy" className="aspect-square w-full object-cover" /> : <div className="aspect-square w-full bg-muted" />}
                <div className="grid gap-1 p-3 text-sm">
                  <Link to="/apps/marketplace/$sellerId" params={{ sellerId: p.sellerId }} className="line-clamp-2 font-medium text-foreground underline-offset-2 hover:underline">{p.title}</Link>
                  <span className="tabular-nums text-foreground">{p.fromPrice === null ? "Price after approval" : `${rupees(p.fromPrice)}${p.minQty && p.minQty > 1 ? ` · min ${p.minQty}` : ""}`}</span>
                  <span className="truncate text-muted-foreground">{p.sellerName} · {sellerCode(p.storeNumber)}</span>
                  {p.inStock ? null : <span className="text-warning">Out of stock</span>}
                </div>
              </li>
            ))}
          </ul>
          {pages > 1 ? (
            <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span>Page {page} of {pages}</span>
              <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
            </nav>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
