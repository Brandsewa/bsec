import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, toast } from "@bs/ui";
import { money } from "../order-parts.tsx";
import { ProductThumb } from "./product-thumb.tsx";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";

export interface PickedVariant {
  productId: string;
  variantId: string;
  productTitle: string;
  variantTitle: string;
  originalPrice: number;
  trackInventory: boolean;
  imageUrl: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Already in the order: shown ticked and locked, so adding twice cannot change quantities by surprise. */
  addedVariantIds: Set<string>;
  addedProductIds: Set<string>;
  onAdd: (picked: PickedVariant[]) => void;
}

interface ProductRow {
  id: string;
  title: string;
  imageUrl?: string | null | undefined;
  variantCount?: number | undefined;
  priceMin?: number | null | undefined;
}

/** Search the catalog, tick several products and add them to the order in one go. */
export function ProductPickerDialog({ open, onOpenChange, addedVariantIds, addedProductIds, onAdd }: Props) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Map<string, PickedVariant>>(new Map());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const results = useQuery(
    orpc.admin.products.list.queryOptions({
      input: { status: "active", limit: 50, ...(search.trim() ? { search: search.trim() } : {}) },
      enabled: open,
      placeholderData: keepPreviousData,
    }),
  );

  function close() {
    setSearch("");
    setPicked(new Map());
    setExpanded(new Set());
    onOpenChange(false);
  }

  function toggle(variant: PickedVariant) {
    setPicked((cur) => {
      const next = new Map(cur);
      if (!next.delete(variant.variantId)) next.set(variant.variantId, variant);
      return next;
    });
  }

  /** A product with one variant is ticked directly; its variant is looked up at that moment. */
  async function toggleSingle(product: ProductRow) {
    const current = [...picked.values()].find((p) => p.productId === product.id);
    if (current) return toggle(current);
    try {
      const detail = await queryClient.fetchQuery(orpc.admin.products.get.queryOptions({ input: { id: product.id } }));
      const v = detail.variants[0];
      if (v) toggle({ productId: product.id, variantId: v.id, productTitle: product.title, variantTitle: v.title, originalPrice: v.price, trackInventory: v.trackInventory, imageUrl: product.imageUrl ?? null });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const items = results.data?.items ?? [];

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add products</DialogTitle>
          <DialogDescription>Tick the products to add to this order.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search products" className="pl-8" placeholder="Search by name, SKU or barcode..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <ul className="max-h-[50svh] divide-y divide-border overflow-y-auto rounded-md border border-border">
          {results.isLoading ? <li className="p-3 text-muted-foreground">Loading products...</li> : null}
          {results.data && items.length === 0 ? <li className="p-3 text-muted-foreground">No active products match.</li> : null}
          {items.map((p) => {
            const several = (p.variantCount ?? 1) > 1;
            const added = !several && addedProductIds.has(p.id);
            const checked = added || [...picked.values()].some((x) => x.productId === p.id);
            const price = p.priceMin == null ? "" : `${several ? "From " : ""}${money(p.priceMin)}`;
            return (
              <li key={p.id}>
                <div className="flex items-center gap-3 p-2.5">
                  {several ? <span className="size-4 shrink-0" /> : <Checkbox aria-label={`Select ${p.title}`} checked={checked} disabled={added} onCheckedChange={() => void toggleSingle(p)} />}
                  <ProductThumb src={p.imageUrl} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">{p.title}</p>
                    <p className="text-muted-foreground">{[price, added ? "Already added" : ""].filter(Boolean).join(" · ")}</p>
                  </div>
                  {several ? (
                    <Button type="button" variant="outline" size="sm" aria-expanded={expanded.has(p.id)} onClick={() => setExpanded((cur) => { const next = new Set(cur); if (!next.delete(p.id)) next.add(p.id); return next; })}>
                      {expanded.has(p.id) ? "Hide options" : `Choose from ${p.variantCount}`}
                    </Button>
                  ) : null}
                </div>
                {several && expanded.has(p.id) ? <VariantChoices product={p} picked={picked} added={addedVariantIds} onToggle={toggle} /> : null}
              </li>
            );
          })}
        </ul>
        {results.data && results.data.total > items.length ? <p className="text-muted-foreground">Showing {items.length} of {results.data.total}. Search to find the rest.</p> : null}
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={close}>Cancel</Button>
          <Button type="button" size="sm" disabled={picked.size === 0} onClick={() => { onAdd([...picked.values()]); close(); }}>
            {picked.size === 0 ? "Add to order" : `Add ${picked.size} to order`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function VariantChoices({ product, picked, added, onToggle }: { product: ProductRow; picked: Map<string, PickedVariant>; added: Set<string>; onToggle: (v: PickedVariant) => void }) {
  const detail = useQuery(orpc.admin.products.get.queryOptions({ input: { id: product.id } }));
  if (detail.isLoading) return <p className="pb-2.5 pl-12 text-muted-foreground">Loading options...</p>;
  return (
    <ul className="grid gap-1 pb-2.5 pr-2.5 pl-12">
      {detail.data?.variants.map((v) => {
        const isAdded = added.has(v.id);
        return (
          <li key={v.id}>
            <label className="flex cursor-pointer items-center gap-3 rounded-md p-1.5 hover:bg-muted">
              <Checkbox
                checked={isAdded || picked.has(v.id)}
                disabled={isAdded}
                onCheckedChange={() => onToggle({ productId: product.id, variantId: v.id, productTitle: product.title, variantTitle: v.title, originalPrice: v.price, trackInventory: v.trackInventory, imageUrl: product.imageUrl ?? null })}
              />
              <span className="min-w-0 flex-1 text-foreground">{v.title}</span>
              <span className="text-muted-foreground">{[v.sku, money(v.price), isAdded ? "Already added" : ""].filter(Boolean).join(" · ")}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}
