"use client";

import { hasSubdivisions, matchRegion, postalLabel, postalRequired, regionLabel } from "@bs/domain/addresses";
import { countryName } from "@bs/contracts/countries";
import { useMarket } from "@/components/market/MarketProvider.tsx";
import { PhoneField } from "@/components/forms/PhoneField.tsx";
import { useShopCountry } from "@/lib/shop-country.ts";
import { useRegions } from "@/lib/use-regions.ts";
import React, { useEffect, useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ModalDialog } from "@bs/blocks/native-dialog";
import { b2bPost, buttonClass, inputClass, inr, minOrderNotice, quietButtonClass, smallButtonClass } from "./shared.ts";

interface Variant {
  variantId: string;
  title: string;
  sku: string | null;
  price: number;
  minQty: number;
  step: number;
  breaks: Array<{ minQty: number; unitPrice: number }>;
  scheme: string | null;
}
interface Catalog {
  products: Array<{ productId: string; title: string; image: string | null; variants: Variant[] }>;
  total: number;
  page: number;
  pageSize: number;
  minOrderValue: number;
}
interface Line {
  variantId: string;
  name: string;
  price: number;
  minQty: number;
  step: number;
  breaks: Variant["breaks"];
  quantity: string;
}
export interface Address {
  companyName?: string | undefined;
  fullName?: string | undefined;
  phone?: string | undefined;
  addressLine1?: string | undefined;
  addressLine2?: string | undefined;
  city?: string | undefined;
  state?: string | undefined;
  pincode?: string | undefined;
  country?: string | undefined;
}
export interface SavedAddress {
  id: string;
  isDefault: boolean;
  address: Address;
}
interface Draft {
  id: string;
  poNumber: string;
  note: string;
  shippingAddress: Address;
  dropped: number;
  items: Array<Omit<Line, "name" | "quantity"> & { productTitle: string; variantTitle: string; quantity: number }>;
}

const regionName = (regions: readonly { code: string; name: string }[], value: string | undefined) => regions.find((r) => r.code === value)?.name ?? value ?? "";
const nameOf = (product: string, variant: string) => (/^Default( Title)?$/.test(variant) ? product : `${product} (${variant})`);
const unitPrice = (l: { price: number; breaks: Variant["breaks"] }, quantity: number) => l.breaks.findLast((b) => quantity >= b.minQty)?.unitPrice ?? l.price;
const addressText = (a: Address | null) => [a?.companyName, a?.fullName, a?.addressLine1, a?.addressLine2, a?.city, a?.state, a?.pincode, a?.phone].filter(Boolean).join(", ");
const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const same = (a: Address | null, b: Address | null) => addressText(a) === addressText(b);

function problem(l: Line): string | null {
  const q = Number(l.quantity);
  if (!Number.isInteger(q) || q < 1) return "Enter a whole number";
  if (q < l.minQty) return `Minimum ${l.minQty}`;
  if (l.step > 1 && (q - l.minQty) % l.step !== 0) return `Steps of ${l.step} from ${l.minQty}`;
  return null;
}

/** Builds a purchase order: the buyer's products and prices on the left, the order on the right. */
export function PurchaseOrderDialog({ companyAddress, saved, draftId, label = "Create purchase order", quiet = false }: { companyAddress: Address | null; saved: SavedAddress[]; draftId?: string; label?: string; quiet?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`${quiet ? quietButtonClass : buttonClass} min-h-8! px-2.5!`} onClick={() => setOpen(true)}>{label}</button>
      {open ? <Editor companyAddress={companyAddress} saved={saved} draftId={draftId} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Editor({ companyAddress, saved, draftId, onClose }: { companyAddress: Address | null; saved: SavedAddress[]; draftId: string | undefined; onClose: () => void }) {
  // The buyer's own default address first; the company's when they have saved none.
  const usual = saved.find((a) => a.isDefault)?.address ?? companyAddress;
  const router = useRouter();
  const base = useId();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const shopCountry = useShopCountry();
  const [lines, setLines] = useState<Line[]>([]);
  const [poNumber, setPoNumber] = useState("");
  const [note, setNote] = useState("");
  const [another, setAnother] = useState<Address | null>(null);
  const [addressing, setAddressing] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let stale = false;
    // Waits for a pause in typing, and drops an answer that arrives after a newer question.
    const timer = setTimeout(() => {
      b2bPost<Catalog>({ action: "catalog", page, ...(q.trim() ? { q: q.trim() } : {}) })
        .then((res) => { if (!stale) { setCatalog(res); setLoadError(""); } })
        .catch((e: unknown) => { if (!stale) setLoadError(message(e)); });
    }, q ? 300 : 0);
    return () => { stale = true; clearTimeout(timer); };
  }, [q, page]);

  useEffect(() => {
    if (!draftId) return;
    b2bPost<Draft>({ action: "draftGet", id: draftId })
      .then((draft) => {
        setLines(draft.items.map(({ productTitle, variantTitle, quantity, ...item }) => ({ ...item, name: nameOf(productTitle, variantTitle), quantity: String(quantity) })));
        setPoNumber(draft.poNumber);
        setNote(draft.note);
        if (draft.shippingAddress.addressLine1 && !same(draft.shippingAddress, usual)) setAnother(draft.shippingAddress);
        if (draft.dropped > 0) setError(`${draft.dropped} item(s) in this draft can no longer be ordered and were left out.`);
      })
      .catch((e: unknown) => setError(message(e)));
    // Loads once for the draft being opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId]);

  const add = (product: Catalog["products"][number], v: Variant) =>
    setLines((all) => (all.some((l) => l.variantId === v.variantId) ? all : [...all, { variantId: v.variantId, name: nameOf(product.title, v.title), price: v.price, minQty: v.minQty, step: v.step, breaks: v.breaks, quantity: String(v.minQty) }]));
  const total = lines.reduce((sum, l) => sum + unitPrice(l, Number(l.quantity) || 0) * (Number(l.quantity) || 0), 0);
  const shipTo = another ?? usual;
  const short = minOrderNotice(total, catalog?.minOrderValue ?? 0);

  async function save(action: "draft" | "submit") {
    if (lines.length === 0) return setError("Add at least one item.");
    const wrong = lines.find((l) => problem(l));
    if (wrong) return setError(`${wrong.name}: ${problem(wrong)}`);
    if (action === "submit" && short) return setError(short);
    if (action === "submit" && !shipTo?.addressLine1) return setError("Add a delivery address.");
    setBusy(action);
    setError("");
    try {
      const { id } = await b2bPost<{ id: string }>({
        action,
        ...(draftId ? { id: draftId } : {}),
        lines: lines.map((l) => ({ variantId: l.variantId, quantity: Number(l.quantity) })),
        ...(poNumber.trim() ? { poNumber } : {}),
        ...(note.trim() ? { note } : {}),
        ...(shipTo?.addressLine1 ? { shippingAddress: { ...shipTo, country: shipTo.country ?? shopCountry } } : {}),
      });
      onClose();
      if (action === "submit") router.push(`/account/trade/orders/${id}`);
      else router.push("/account/trade?tab=purchase-orders");
      router.refresh();
    } catch (e) {
      setError(message(e));
      setBusy("");
    }
  }

  return (
    <ModalDialog open onClose={onClose} labelledBy={`${base}-title`} lightDismiss={false} className="m-auto h-[min(48rem,90dvh)] w-[min(72rem,calc(100vw-1.5rem))] max-w-none rounded-lg border border-[var(--border)] bg-[var(--muted)] p-0 text-[var(--foreground)] backdrop:bg-black/50">
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] p-4">
          <h2 id={`${base}-title`} className="text-base font-semibold">{draftId ? "Edit draft" : "Create purchase order"}</h2>
          <button type="button" className={quietButtonClass} onClick={onClose}>Close</button>
        </div>

        {/* phones stack the two parts in one scrolling column: as a shrinking grid they overlapped and ran off the side */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 sm:p-4 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:overflow-hidden">
          <section aria-label="Products" className="flex min-w-0 shrink-0 flex-col gap-3 lg:min-h-0 lg:shrink">
            <input type="search" autoFocus aria-label="Search products" placeholder="Search by product or SKU" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className={inputClass} />
            <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-white lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
              {(catalog?.products ?? []).map((product) => (
                <li key={product.productId} className="flex gap-3 p-3">
                  {product.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={product.image} alt="" loading="lazy" width={48} height={48} className="size-12 shrink-0 rounded-md border border-[var(--border)] object-cover" />
                  ) : (
                    <span aria-hidden className="size-12 shrink-0 rounded-md border border-[var(--border)] bg-[var(--muted)]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium" title={product.title}>{product.title}</p>
                    <ul>
                      {product.variants.map((v) => {
                        const added = lines.some((l) => l.variantId === v.variantId);
                        return (
                          <li key={v.variantId} className="flex flex-wrap items-center gap-2 py-1 text-sm">
                            <span className="min-w-0 flex-1 basis-40 text-[var(--muted-foreground)]">
                              {[/^Default( Title)?$/.test(v.title) ? "" : v.title, v.sku, v.minQty > 1 ? `min ${v.minQty}` : "", v.step > 1 ? `steps of ${v.step}` : "", v.scheme, ...v.breaks.map((b) => `${b.minQty}+ at ${inr(b.unitPrice)}`)].filter(Boolean).join(" · ")}
                            </span>
                            <span className="shrink-0 tabular-nums">{inr(v.price)}</span>
                            <button type="button" className={smallButtonClass} disabled={added} aria-label={`${added ? "Added" : "Add"} ${nameOf(product.title, v.title)}`} onClick={() => add(product, v)}>{added ? "Added" : "Add"}</button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </li>
              ))}
              {catalog && catalog.products.length === 0 ? <li className="p-6 text-center text-sm text-[var(--muted-foreground)]">No products found.</li> : null}
              {!catalog && !loadError ? <li className="p-6 text-center text-sm text-[var(--muted-foreground)]">Loading products...</li> : null}
              {loadError ? <li role="alert" className="p-3 text-sm text-destructive">{loadError}</li> : null}
            </ul>
            {catalog && catalog.total > catalog.pageSize ? (
              <nav aria-label="Product pages" className="flex items-center justify-between gap-3 text-sm">
                <button type="button" className={quietButtonClass} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <span aria-live="polite">Page {page} of {Math.ceil(catalog.total / catalog.pageSize)}</span>
                <button type="button" className={quietButtonClass} disabled={page * catalog.pageSize >= catalog.total} onClick={() => setPage(page + 1)}>Next</button>
              </nav>
            ) : null}
          </section>

          <section aria-label="Your order" className="flex min-w-0 shrink-0 flex-col gap-3 rounded-lg border border-[var(--border)] bg-white p-3 lg:min-h-0 lg:shrink lg:overflow-y-auto">
            <h3 className="text-sm font-semibold">Your order</h3>
            {lines.length === 0 ? <p className="text-sm text-[var(--muted-foreground)]">Add products from the list.</p> : null}
            <ul className="divide-y divide-[var(--border)]">
              {lines.map((l) => {
                const quantity = Number(l.quantity) || 0;
                const issue = problem(l);
                return (
                  <li key={l.variantId} className="py-2 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 basis-full sm:basis-0">
                        <span className="block break-words sm:truncate" title={l.name}>{l.name}</span>
                        <span className="block text-xs text-[var(--muted-foreground)] tabular-nums">{inr(unitPrice(l, quantity))} each</span>
                      </span>
                      <input type="number" inputMode="numeric" min={l.minQty} step={l.step} aria-label={`Quantity of ${l.name}`} value={l.quantity} onChange={(e) => setLines((all) => all.map((x) => (x.variantId === l.variantId ? { ...x, quantity: e.target.value } : x)))} className="w-20 rounded-md border border-[var(--border)] bg-white px-2 py-1.5 text-sm" />
                      <span className="ml-auto w-24 shrink-0 text-right tabular-nums sm:ml-0">{inr(unitPrice(l, quantity) * quantity)}</span>
                      <button type="button" className="shrink-0 underline" aria-label={`Remove ${l.name}`} onClick={() => setLines((all) => all.filter((x) => x.variantId !== l.variantId))}>Remove</button>
                    </div>
                    {issue ? <p className="text-xs text-destructive">{issue}</p> : null}
                  </li>
                );
              })}
            </ul>
            <div>
              <label htmlFor={`${base}-po`} className="mb-1 block text-sm font-medium">Your PO number (optional)</label>
              <input id={`${base}-po`} value={poNumber} maxLength={60} onChange={(e) => setPoNumber(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor={`${base}-note`} className="mb-1 block text-sm font-medium">Note to the seller (optional)</label>
              <textarea id={`${base}-note`} rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} className={inputClass} />
            </div>
            <div className="text-sm">
              <p className="font-medium">Deliver to</p>
              <p className="break-words text-[var(--muted-foreground)]">{addressText(shipTo) || "No delivery address saved. Add one."}</p>
              <div className="flex flex-wrap gap-3">
                <button type="button" className="underline" onClick={() => setAddressing(true)}>Use another address</button>
                {another && usual ? <button type="button" className="underline" onClick={() => setAnother(null)}>Back to the default address</button> : null}
              </div>
            </div>
            <dl className="space-y-1 border-t border-[var(--border)] pt-3 text-sm">
              <div className="flex justify-between gap-3 font-semibold">
                <dt>Goods total</dt>
                <dd className="tabular-nums" aria-live="polite">{inr(total)}</dd>
              </div>
            </dl>
            {short ? <p role="status" className="text-sm text-destructive">{short}</p> : null}
            <p className="text-xs text-[var(--muted-foreground)]">Shipping, other charges and tax are added by the seller in the sales order. No payment now.</p>
          </section>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border)] p-4">
          <p role="alert" className="mr-auto text-sm text-destructive">{error === short ? "" : error}</p>
          <button type="button" className={quietButtonClass} disabled={busy !== ""} onClick={() => void save("draft")}>{busy === "draft" ? "Saving..." : "Save as draft"}</button>
          <button type="button" className={buttonClass} disabled={busy !== ""} onClick={() => void save("submit")}>{busy === "submit" ? "Sending..." : "Send purchase order"}</button>
        </div>
      </div>
      {addressing ? <AddressDialog start={another} saved={saved} companyAddress={companyAddress} onClose={() => setAddressing(false)} onUse={(a) => { setAnother(a); setAddressing(false); }} /> : null}
    </ModalDialog>
  );
}

const FIELDS: Array<{ name: keyof Address; label: string; required?: boolean; type?: string; inputMode?: "numeric"; autoComplete: string }> = [
  { name: "companyName", label: "Business name (optional)", autoComplete: "shipping organization" },
  { name: "fullName", label: "Contact name", required: true, autoComplete: "shipping name" },
  { name: "phone", label: "Phone", required: true, type: "tel", autoComplete: "shipping tel" },
  { name: "addressLine1", label: "Address line 1", required: true, autoComplete: "shipping address-line1" },
  { name: "addressLine2", label: "Address line 2 (optional)", autoComplete: "shipping address-line2" },
  { name: "city", label: "City", required: true, autoComplete: "shipping address-level2" },
  { name: "state", label: "State", required: true, autoComplete: "shipping address-level1" },
  { name: "pincode", label: "PIN code", required: true, inputMode: "numeric", autoComplete: "shipping postal-code" },
];

/** Where else this order can go: an address already saved, or a new one. */
export function AddressDialog({ start, saved, companyAddress, onUse, onClose }: { start: Address | null; saved: SavedAddress[]; companyAddress: Address | null; onUse: (a: Address) => void; onClose: () => void }) {
  const base = useId();
  const choices = [
    ...saved.map((a) => ({ id: a.id, label: a.isDefault ? "Saved · default" : "Saved", address: a.address })),
    ...(companyAddress?.addressLine1 ? [{ id: "company", label: "Company address", address: companyAddress }] : []),
  ];
  const [view, setView] = useState<"saved" | "new">(choices.length > 0 ? "saved" : "new");
  const [picked, setPicked] = useState(choices[0]?.id ?? "");
  const shopCountry = useShopCountry();
  const [country, setCountry] = useState(start?.country?.length === 2 ? start.country : shopCountry);
  const [phone, setPhone] = useState(start?.phone ?? "");
  const regions = useRegions(country);
  // The countries of the markets on offer; a store with one market has only its own.
  const markets = useMarket().markets;
  const countries = [...new Set([...(markets?.flatMap((m) => m.countries.map((c) => c.code)) ?? [shopCountry]), country])];
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (view === "saved") {
      const found = choices.find((c) => c.id === picked);
      if (found) onUse(found.address);
      return;
    }
    const data = new FormData(e.currentTarget);
    const typed = Object.fromEntries(FIELDS.map((f) => [f.name, String(data.get(f.name) ?? "").trim() || undefined])) as Address;
    // A state picked by name is stored as the list's own value (the two-letter code for the US and Canada).
    onUse({ ...typed, ...(regions && typed.state ? { state: matchRegion(country, regions, typed.state) || typed.state } : {}), country });
  }
  return (
    <ModalDialog open onClose={onClose} labelledBy={`${base}-title`} className="m-auto max-h-[90dvh] w-[min(34rem,calc(100vw-1.5rem))] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--muted)] p-4 text-[var(--foreground)] backdrop:bg-black/50">
      <h2 id={`${base}-title`} className="text-base font-semibold">Deliver this order to</h2>
      <p className="mb-3 text-sm text-[var(--muted-foreground)]">For this order only.</p>
      <form onSubmit={submit} className="space-y-3">
        <fieldset className="flex gap-1 rounded-lg border border-[var(--border)] bg-white p-1">
          <legend className="sr-only">Which address</legend>
          {([["saved", "My saved addresses"], ["new", "New address"]] as const).map(([value, text]) => (
            <label key={value} className="flex-1 cursor-pointer rounded-md px-3 py-1.5 text-center text-sm font-medium has-checked:bg-[var(--foreground)] has-checked:text-[var(--background)] has-focus-visible:outline-2">
              <input type="radio" name={`${base}-view`} className="sr-only" checked={view === value} onChange={() => setView(value)} />
              {text}
            </label>
          ))}
        </fieldset>

        {view === "saved" ? (
          choices.length === 0 ? (
            <p className="text-sm text-[var(--muted-foreground)]">You have no saved addresses yet.</p>
          ) : (
            <fieldset className="space-y-2">
              <legend className="sr-only">Saved addresses</legend>
              {choices.map((c) => (
                <label key={c.id} className="flex cursor-pointer gap-3 rounded-lg border border-[var(--border)] bg-white p-3 text-sm has-checked:border-[var(--foreground)]">
                  <input type="radio" name={`${base}-saved`} checked={picked === c.id} onChange={() => setPicked(c.id)} />
                  <span className="min-w-0 break-words">
                    <span className="block text-xs text-[var(--muted-foreground)]">{c.label}</span>
                    {addressText(c.address)}
                  </span>
                </label>
              ))}
            </fieldset>
          )
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {countries.length > 1 ? (
              <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm sm:col-span-2">
                <legend className="mb-1 font-medium">Country</legend>
                {countries.map((c) => (
                  <label key={c} className="flex cursor-pointer items-center gap-1.5">
                    <input type="radio" name={`${base}-country`} checked={country === c} onChange={() => setCountry(c)} />
                    {countryName(c)}
                  </label>
                ))}
              </fieldset>
            ) : null}
            {FIELDS.map((f) => (
              <div key={f.name} className={f.name === "companyName" || f.name === "phone" ? "sm:col-span-2" : undefined}>
                {f.name === "phone" ? (
                  <PhoneField id={`${base}-phone`} name="phone" label={f.label} required section="shipping" forDelivery country={country} value={phone} onChange={setPhone} labelAbove labelClassName="text-sm font-medium" inputClassName={inputClass} />
                ) : (
                  <>
                    <label htmlFor={`${base}-${f.name}`} className="mb-1 block text-sm font-medium">{f.name === "state" ? regionLabel(country) : f.name === "pincode" ? postalLabel(country) : f.label}</label>
                    {f.name === "state" && hasSubdivisions(country) ? (
                      // Type to search, pick from the list; the value must be one of them.
                      <>
                        <input
                          key={regions ? country : "loading"}
                          id={`${base}-state`}
                          name="state"
                          list={`${base}-states`}
                          autoComplete={f.autoComplete}
                          required
                          defaultValue={regions ? regionName(regions, start?.state) : (start?.state ?? "")}
                          onChange={(e) => e.target.setCustomValidity(!regions || matchRegion(country, regions, e.target.value) ? "" : `Choose a ${regionLabel(country).toLowerCase()} from the list`)}
                          className={inputClass}
                        />
                        <datalist id={`${base}-states`}>
                          {(regions ?? []).map((r) => (
                            <option key={r.code} value={r.name} />
                          ))}
                        </datalist>
                      </>
                    ) : (
                      <input id={`${base}-${f.name}`} name={f.name} type={f.type} inputMode={f.name === "pincode" && country !== "IN" ? undefined : f.inputMode} autoComplete={f.autoComplete} required={f.name === "state" ? false : f.name === "pincode" ? postalRequired(country) : f.required} defaultValue={start?.[f.name] ?? ""} className={inputClass} />
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={quietButtonClass} onClick={onClose}>Cancel</button>
          <button type="submit" className={buttonClass} disabled={view === "saved" && choices.length === 0}>Use this address</button>
        </div>
      </form>
    </ModalDialog>
  );
}
