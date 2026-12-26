import { useState } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { ImageOff, Plus, Trash2 } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, addressValueProblem, toast } from "@bs/ui";
import { phoneValueProblem } from "@bs/contracts/addresses";
import { useStoreCountry } from "../../lib/store-country.ts";
import type { B2bAddressData, B2bOrderCatalog } from "@bs/contracts";
import { AddressFields, addressDraft, LabeledInput, Pager, toCount, toMinor, type AddressDraft } from "./b2b-parts.tsx";
import { money } from "../order-parts.tsx";
import { errorMessage } from "../../lib/errors.ts";
import { client, orpc } from "../../lib/orpc.ts";

type Product = B2bOrderCatalog["products"][number];
type Variant = Product["variants"][number];
interface Line {
  product: Product;
  variant: Variant;
  quantity: string;
}

const variantName = (v: Variant) => (/^Default( Title)?$/.test(v.title) ? "" : v.title);
const unitPrice = (v: Variant, quantity: number) => v.breaks.findLast((b) => quantity >= b.minQty)?.unitPrice ?? v.price;
const addressText = (a: Partial<B2bAddressData> | null) => [a?.companyName, a?.fullName, a?.addressLine1, a?.addressLine2, a?.city, a?.state, a?.pincode, a?.phone].filter(Boolean).join(", ");
const complete = (a: AddressDraft) =>
  Boolean(a.fullName.trim()) &&
  phoneValueProblem(a.phone, a.country) === null &&
  addressValueProblem({ country: a.country, line1: a.addressLine1, line2: a.addressLine2, city: a.city, state: a.state, postalCode: a.pincode }) === null;

/** Staff build an order for a company: its products and prices on the left, the order on the right. */
export function CreateOrderDialog({ companyId, companyName, address, currency, onClose, onCreated }: { companyId: string; companyName: string; address: B2bAddressData | null; currency: string; onClose: () => void; onCreated: (id: string, number: string) => void }) {
  const storeCountry = useStoreCountry();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const catalog = useQuery({ ...orpc.admin.b2b.companies.catalog.queryOptions({ input: { id: companyId, page, ...(q.trim() ? { q: q.trim() } : {}) } }), placeholderData: keepPreviousData });
  const [lines, setLines] = useState<Line[]>([]);
  const [shipping, setShipping] = useState("");
  const [packaging, setPackaging] = useState("");
  const [other, setOther] = useState("");
  const [otherLabel, setOtherLabel] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [note, setNote] = useState("");
  const [another, setAnother] = useState<AddressDraft | null>(null);
  const [editing, setEditing] = useState<AddressDraft | null>(null);

  const add = (product: Product, variant: Variant) =>
    setLines((all) => (all.some((l) => l.variant.variantId === variant.variantId) ? all : [...all, { product, variant, quantity: String(variant.minQty) }]));
  const setQuantity = (variantId: string, quantity: string) => setLines((all) => all.map((l) => (l.variant.variantId === variantId ? { ...l, quantity } : l)));
  const remove = (variantId: string) => setLines((all) => all.filter((l) => l.variant.variantId !== variantId));

  const amounts = [shipping, packaging, other].map((v) => (v.trim() ? toMinor(v) : 0));
  const goods = lines.reduce((sum, l) => sum + unitPrice(l.variant, toCount(l.quantity) ?? 0) * (toCount(l.quantity) ?? 0), 0);
  const charges = amounts.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  const shipTo = another ? addressText(another) : addressText(address);
  const minimum = catalog.data?.minOrderValue ?? 0;
  const short = Math.max(0, minimum - goods);

  const create = useMutation({
    mutationFn: () =>
      client.admin.b2b.companies.createOrder({
        id: companyId,
        lines: lines.map((l) => ({ variantId: l.variant.variantId, quantity: toCount(l.quantity) ?? 0 })),
        ...(poNumber.trim() ? { poNumber } : {}),
        ...(note.trim() ? { note } : {}),
        ...(another ? { shippingAddress: { ...another, companyName: another.companyName || undefined, addressLine2: another.addressLine2 || undefined, country: "IN" } } : {}),
        charges: { shippingAmount: amounts[0] ?? 0, packagingAmount: amounts[1] ?? 0, otherAmount: amounts[2] ?? 0, ...(otherLabel.trim() ? { otherLabel } : {}) },
      }),
    onSuccess: ({ id, number }) => onCreated(id, number),
    onError: (e) => toast.error(errorMessage(e)),
  });

  function submit() {
    if (lines.length === 0) return toast.error("Add at least one item");
    if (lines.some((l) => !toCount(l.quantity))) return toast.error("Give every item a quantity");
    if (amounts.includes(null)) return toast.error("Enter charges as numbers");
    if (short > 0) return toast.error(`Add ${money(short, currency)} more to reach the minimum order value of ${money(minimum, currency)}`);
    create.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>Create order for {companyName}</DialogTitle>
          <DialogDescription>Their prices. You then send the sales order as usual.</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:overflow-hidden">
          <section aria-label="Products" className="flex min-h-0 flex-col gap-3">
            <Input type="search" autoFocus aria-label="Search products" placeholder="Search by product or SKU" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
            <ul className="divide-y divide-border/60 rounded-lg border border-border lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
              {(catalog.data?.products ?? []).map((product) => (
                <li key={product.productId} className="flex gap-3 p-3">
                  {product.image ? (
                    <img src={product.image} alt="" loading="lazy" className="size-12 shrink-0 rounded-md border border-border object-cover" />
                  ) : (
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground"><ImageOff className="size-4" aria-hidden /></span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium" title={product.title}>{product.title}</p>
                    <ul>
                      {product.variants.map((variant) => {
                        const added = lines.some((l) => l.variant.variantId === variant.variantId);
                        const label = `${product.title} ${variantName(variant)}`.trim();
                        return (
                          <li key={variant.variantId} className="flex items-center gap-2 py-1 text-sm">
                            <span className="min-w-0 flex-1 truncate text-muted-foreground">
                              {[variantName(variant), variant.sku, variant.minQty > 1 ? `min ${variant.minQty}` : "", variant.step > 1 ? `steps of ${variant.step}` : "", variant.scheme].filter(Boolean).join(" · ")}
                            </span>
                            <span className="shrink-0 tabular-nums">{money(variant.price, currency)}</span>
                            <Button type="button" variant="outline" size="sm" disabled={added} aria-label={added ? `${label} added` : `Add ${label}`} onClick={() => add(product, variant)}>
                              {added ? "Added" : <><Plus aria-hidden /> Add</>}
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </li>
              ))}
              {catalog.data && catalog.data.products.length === 0 ? <li className="p-6 text-center text-sm text-muted-foreground">No products match.</li> : null}
              {catalog.error ? <li className="p-3 text-sm text-destructive">{errorMessage(catalog.error)}</li> : null}
            </ul>
            <Pager page={page} pageSize={catalog.data?.pageSize ?? 20} total={catalog.data?.total ?? 0} onPage={setPage} />
          </section>

          <section aria-label="Order" className="flex min-h-0 flex-col gap-3 rounded-lg border border-border p-3 lg:overflow-y-auto">
            <h3 className="text-sm font-semibold">Order</h3>
            {lines.length === 0 ? <p className="text-sm text-muted-foreground">Add products from the list.</p> : null}
            <ul className="divide-y divide-border/60">
              {lines.map((l) => {
                const name = `${l.product.title} ${variantName(l.variant)}`.trim();
                const quantity = toCount(l.quantity) ?? 0;
                return (
                  <li key={l.variant.variantId} className="flex items-center gap-2 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate" title={name}>{name}</span>
                      <span className="block text-xs text-muted-foreground tabular-nums">{money(unitPrice(l.variant, quantity), currency)} each</span>
                    </span>
                    <Input aria-label={`Quantity of ${name}`} inputMode="numeric" className="w-20" value={l.quantity} onChange={(e) => setQuantity(l.variant.variantId, e.target.value)} />
                    <span className="w-24 shrink-0 text-right tabular-nums">{money(unitPrice(l.variant, quantity) * quantity, currency)}</span>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={() => remove(l.variant.variantId)}><Trash2 aria-hidden /></Button>
                  </li>
                );
              })}
            </ul>
            <div className="grid gap-3 sm:grid-cols-2">
              <LabeledInput label="Shipping" inputMode="decimal" value={shipping} onChange={setShipping} />
              <LabeledInput label="Packaging" inputMode="decimal" value={packaging} onChange={setPackaging} />
              <LabeledInput label="Other charge" inputMode="decimal" value={other} onChange={setOther} />
              <LabeledInput label="Other charge is for" value={otherLabel} onChange={setOtherLabel} />
              <LabeledInput label="Buyer's PO number" value={poNumber} onChange={setPoNumber} maxLength={60} />
              <LabeledInput label="Note" value={note} onChange={setNote} maxLength={2000} />
            </div>
            <div className="text-sm">
              <p className="font-medium">Deliver to</p>
              <p className="break-words text-muted-foreground">{shipTo || "No delivery address saved. Add one."}</p>
              <div className="flex gap-3">
                <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setEditing(another ?? addressDraft(null, storeCountry))}>Use another address</Button>
                {another ? <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setAnother(null)}>Back to the company address</Button> : null}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-y-1 border-t border-border/60 pt-3 text-sm">
              <dt className="text-muted-foreground">Goods</dt>
              <dd className="text-right tabular-nums">{money(goods, currency)}</dd>
              <dt className="text-muted-foreground">Charges</dt>
              <dd className="text-right tabular-nums">{money(charges, currency)}</dd>
              <dt className="font-semibold">Total before GST</dt>
              <dd className="text-right font-semibold tabular-nums">{money(goods + charges, currency)}</dd>
            </dl>
            {short > 0 ? (
              <p role="status" className="text-sm text-destructive">Minimum order value {money(minimum, currency)} not reached. Add {money(short, currency)} more.</p>
            ) : null}
            <p className="text-xs text-muted-foreground">GST is worked out on the sales order.</p>
          </section>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>Close</Button>
          <Button type="button" size="sm" disabled={create.isPending || lines.length === 0} onClick={submit}>{create.isPending ? "Creating..." : "Create order"}</Button>
        </DialogFooter>

        <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Deliver this order to</DialogTitle>
              <DialogDescription>For this order only. The company's saved address stays as it is.</DialogDescription>
            </DialogHeader>
            {editing ? (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  // The outer order form is not submitted by this one.
                  e.stopPropagation();
                  if (!complete(editing)) return toast.error("Fill in the name, a valid phone number and the full address");
                  setAnother(editing);
                  setEditing(null);
                }}
              >
                <AddressFields value={editing} onChange={setEditing} />
                <DialogFooter>
                  <Button type="submit" size="sm">Use this address</Button>
                </DialogFooter>
              </form>
            ) : null}
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
