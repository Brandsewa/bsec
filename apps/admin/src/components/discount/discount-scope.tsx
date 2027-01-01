import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gift, Layers, Package, Plus, Tag, Trash2, Truck, X } from "lucide-react";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, Field, FieldDescription, FieldGroup, FieldLabel, Input, SimpleSelect } from "@bs/ui";
import type { DiscountAppliesTo, DiscountRules } from "@bs/contracts/discount-rules";
import { orpc } from "../../lib/orpc.ts";
import { ProductPickerDialog, type PickedProduct } from "../product/product-picker-dialog.tsx";
import { BundleCard, BxgyCard, bundleFromRules, bundleToRules, bundleValid, bxgyFromRules, bxgyToRules, bxgyValid, emptyBundle, emptyBxgy, type BundleState, type BxgyState } from "./discount-offer-forms.tsx";

/** The three families of discount a merchant picks from (Shopify's classes): what the discount takes money off. */
export type DiscountKind = "products" | "order" | "shipping" | "bxgy" | "bundle";

export type DiscountType = "percent" | "fixed" | "free_shipping" | "buy_x_get_y" | "bundle";

/** The stored type a kind needs; a goods discount keeps the percent or fixed choice it already had. */
export function typeForKind(kind: DiscountKind, current: DiscountType): DiscountType {
  if (kind === "shipping") return "free_shipping";
  if (kind === "bxgy") return "buy_x_get_y";
  if (kind === "bundle") return "bundle";
  return current === "fixed" ? "fixed" : "percent";
}

export interface TierRow {
  /** Whole currency units (spend) or an item count (quantity). */
  threshold: string;
  /** A percentage, or whole currency units for a fixed amount. */
  value: string;
}

export interface ScopeState {
  /** "all" = the whole catalog: stored as `appliesTo: all`, the same as an order discount. */
  target: "all" | "products" | "collections";
  products: PickedProduct[];
  collectionIds: string[];
  /** Whole currency units, "" = no cap. */
  maxDiscount: string;
  excludeOnSale: boolean;
  oncePerOrder: boolean;
  /** Quantity or spend tiers ("buy 3, get 5% off"). */
  tiersOn: boolean;
  tierBy: "subtotal" | "quantity";
  tiers: TierRow[];
  countEligibleOnly: boolean;
  /** Free shipping: whole currency units, "" = waive all of it. */
  maxShipping: string;
  /** Free shipping: market ids; empty = every market. */
  markets: string[];
  bxgy: BxgyState;
  bundle: BundleState;
}

export const emptyScope: ScopeState = {
  target: "products",
  products: [],
  collectionIds: [],
  maxDiscount: "",
  excludeOnSale: false,
  oncePerOrder: false,
  tiersOn: false,
  tierBy: "quantity",
  tiers: [{ threshold: "", value: "" }],
  // "3 products" means 3 of the chosen items unless the merchant says otherwise.
  countEligibleOnly: true,
  maxShipping: "",
  markets: [],
  bxgy: emptyBxgy,
  bundle: emptyBundle,
};

const toUnits = (minor: number) => String(minor / 100);

/** The kind and the scope fields a stored discount starts the edit form with. */
export function scopeFromDiscount(d: {
  type: string;
  appliesTo: DiscountAppliesTo;
  appliesToItems?: Array<{ id: string; title: string }> | undefined;
  rules: DiscountRules;
}): { kind: DiscountKind; scope: ScopeState } {
  const kind: DiscountKind =
    d.type === "free_shipping" ? "shipping" : d.type === "buy_x_get_y" ? "bxgy" : d.type === "bundle" ? "bundle" : d.appliesTo.type === "all" ? "order" : "products";
  const names = new Map((d.appliesToItems ?? []).map((i) => [i.id, i.title]));
  // A discount without tiers yet starts on "number of items"; stored tiers keep their meaning (missing = amount spent).
  const tierBy = d.rules.tierBy ?? (d.rules.tiers?.length ? "subtotal" : "quantity");
  return {
    kind,
    scope: {
      target: d.appliesTo.type === "collections" ? "collections" : "products",
      products: d.appliesTo.type === "products" ? (d.appliesToItems ?? d.appliesTo.productIds.map((id) => ({ id, title: "Product" }))).map((p) => ({ id: p.id, title: p.title })) : [],
      collectionIds: d.appliesTo.type === "collections" ? d.appliesTo.collectionIds : [],
      maxDiscount: d.rules.maxDiscount ? toUnits(d.rules.maxDiscount) : "",
      excludeOnSale: d.rules.excludeOnSale ?? false,
      oncePerOrder: d.rules.oncePerOrder ?? false,
      tiersOn: Boolean(d.rules.tiers?.length),
      tierBy,
      tiers: d.rules.tiers?.length
        ? d.rules.tiers.map((t) => ({
            threshold: tierBy === "subtotal" ? toUnits(t.threshold) : String(t.threshold),
            value: d.type === "fixed" ? toUnits(t.value) : String(t.value),
          }))
        : [{ threshold: "", value: "" }],
      countEligibleOnly: d.rules.tiers?.length ? (d.rules.countEligibleOnly ?? false) : true,
      maxShipping: d.rules.maxShipping ? toUnits(d.rules.maxShipping) : "",
      markets: d.rules.markets ?? [],
      bxgy: d.rules.bxgy ? bxgyFromRules(d.rules.bxgy, names) : emptyBxgy,
      bundle: d.rules.bundle ? bundleFromRules(d.rules.bundle, names) : emptyBundle,
    },
  };
}

const positive = (raw: string) => {
  const n = Number(raw);
  return raw.trim() !== "" && Number.isFinite(n) && n > 0;
};

/** True when the scope fields describe a valid discount of this kind. */
export function scopeValid(kind: DiscountKind, type: DiscountType, scope: ScopeState): boolean {
  if (kind === "bxgy") return bxgyValid(scope.bxgy);
  if (kind === "bundle") return bundleValid(scope.bundle);
  if (kind === "products" && scope.target !== "all") {
    if (scope.target === "products" ? scope.products.length === 0 : scope.collectionIds.length === 0) return false;
  }
  if (scope.maxDiscount.trim() !== "" && type === "percent" && !positive(scope.maxDiscount)) return false;
  if (kind === "shipping") return scope.maxShipping.trim() === "" || positive(scope.maxShipping);
  if (scope.tiersOn) {
    if (scope.tiers.length === 0) return false;
    let before = 0;
    for (const t of scope.tiers) {
      if (!positive(t.threshold) || !positive(t.value)) return false;
      if (scope.tierBy === "quantity" && !Number.isInteger(Number(t.threshold))) return false;
      if (type === "percent" && Number(t.value) > 100) return false;
      if (Number(t.threshold) <= before) return false;
      before = Number(t.threshold);
    }
  }
  return true;
}

/** The `appliesTo` and `rules` the API takes, from the form. Amounts go from whole currency units to minor units. */
export function buildSetup(kind: DiscountKind, type: DiscountType, scope: ScopeState): { appliesTo: DiscountAppliesTo; rules: DiscountRules } {
  const appliesTo: DiscountAppliesTo =
    kind !== "products" || scope.target === "all"
      ? { type: "all" }
      : scope.target === "products"
        ? { type: "products", productIds: scope.products.map((p) => p.id) }
        : { type: "collections", collectionIds: scope.collectionIds };
  const rules: DiscountRules = {};
  if (kind === "bxgy" || kind === "bundle") {
    if (kind === "bxgy") rules.bxgy = bxgyToRules(scope.bxgy);
    else rules.bundle = bundleToRules(scope.bundle);
    if (scope.excludeOnSale) rules.excludeOnSale = true;
    return { appliesTo: { type: "all" }, rules };
  }
  if (kind === "shipping") {
    if (scope.maxShipping.trim() !== "") rules.maxShipping = Math.round(Number(scope.maxShipping) * 100);
    if (scope.markets.length > 0) rules.markets = scope.markets;
    return { appliesTo, rules };
  }
  if (type === "percent" && scope.maxDiscount.trim() !== "") rules.maxDiscount = Math.round(Number(scope.maxDiscount) * 100);
  if (scope.excludeOnSale) rules.excludeOnSale = true;
  if (appliesTo.type !== "all" && type === "fixed" && scope.oncePerOrder) rules.oncePerOrder = true;
  if (scope.tiersOn) {
    rules.tiers = scope.tiers.map((t) => ({
      threshold: scope.tierBy === "subtotal" ? Math.round(Number(t.threshold) * 100) : Math.round(Number(t.threshold)),
      value: type === "fixed" ? Math.round(Number(t.value) * 100) : Math.round(Number(t.value)),
    }));
    if (scope.tierBy === "quantity") rules.tierBy = "quantity";
    if (appliesTo.type !== "all" && scope.countEligibleOnly) rules.countEligibleOnly = true;
  }
  return { appliesTo, rules };
}

const KINDS: Array<{ kind: DiscountKind; title: string; text: string; icon: typeof Package }> = [
  { kind: "products", title: "Amount off products", text: "A percentage or amount off chosen products or collections.", icon: Package },
  { kind: "order", title: "Amount off order", text: "A percentage or amount off the whole order.", icon: Tag },
  { kind: "bxgy", title: "Buy X get Y", text: "Buy some items, get others free or cheaper. Works for free gifts too.", icon: Gift },
  { kind: "bundle", title: "Bundle price", text: "Any group of items together for one fixed price.", icon: Layers },
  { kind: "shipping", title: "Free shipping", text: "Waive the shipping charge on an order.", icon: Truck },
];

/** Step one: what kind of discount this is. */
export function DiscountKindCards({ kind, onChange }: { kind: DiscountKind; onChange: (k: DiscountKind) => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Discount type</CardTitle>
        <CardDescription>What should the discount take money off?</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label="Discount type">
          {KINDS.map(({ kind: k, title, text, icon: Icon }) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => onChange(k)}
              className={`flex flex-col gap-1 rounded-lg border p-3 text-left transition-colors ${kind === k ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40"}`}
            >
              <span className="flex items-center gap-2 font-medium text-foreground">
                <Icon className="size-4" aria-hidden /> {title}
              </span>
              <span className="text-muted-foreground">{text}</span>
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function ShippingOptions({ sym, scope, set }: { sym: string; scope: ScopeState; set: (patch: Partial<ScopeState>) => void }) {
  const markets = useQuery(orpc.admin.markets.list.queryOptions({}));
  const list = markets.data?.markets ?? [];
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="discount-max-ship">Most to waive ({sym}, optional)</FieldLabel>
        <Input id="discount-max-ship" type="number" min={1} step="1" value={scope.maxShipping} onChange={(e) => set({ maxShipping: e.target.value })} placeholder="Waive all of it" />
        <FieldDescription>For example, free shipping up to {sym}100: the customer pays any shipping above that.</FieldDescription>
      </Field>
      {list.length > 1 ? (
        <Field>
          <FieldLabel>Markets ({scope.markets.length === 0 ? "all" : scope.markets.length})</FieldLabel>
          <ul className="grid gap-1">
            {list.map((m) => (
              <li key={m.id}>
                <label className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-muted/40">
                  <Checkbox checked={scope.markets.includes(m.id)} onCheckedChange={(on) => set({ markets: on ? [...scope.markets, m.id] : scope.markets.filter((x) => x !== m.id) })} />
                  <span className="truncate">{m.name}</span>
                </label>
              </li>
            ))}
          </ul>
          <FieldDescription>Tick none to offer it in every market.</FieldDescription>
        </Field>
      ) : null}
    </FieldGroup>
  );
}

function TierEditor({ type, sym, scope, set }: { type: DiscountType; sym: string; scope: ScopeState; set: (patch: Partial<ScopeState>) => void }) {
  const setRow = (i: number, patch: Partial<TierRow>) => set({ tiers: scope.tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const valueLabel = type === "percent" ? "Discount (%)" : `Discount (${sym})`;
  return (
    <div className="grid gap-3">
      <Field>
        <FieldLabel htmlFor="discount-tier-by">Levels are based on</FieldLabel>
        <SimpleSelect
          id="discount-tier-by"
          value={scope.tierBy}
          onChange={(v) => set({ tierBy: v as ScopeState["tierBy"] })}
          options={[
            { value: "quantity", label: "Number of items" },
            { value: "subtotal", label: "Amount spent" },
          ]}
        />
      </Field>
      <div className="grid gap-2">
        {scope.tiers.map((t, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
            <Field>
              <FieldLabel htmlFor={`tier-threshold-${i}`}>{scope.tierBy === "subtotal" ? `Spend at least (${sym})` : "Buy at least (items)"}</FieldLabel>
              <Input id={`tier-threshold-${i}`} type="number" min={1} step="1" value={t.threshold} onChange={(e) => setRow(i, { threshold: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`tier-value-${i}`}>{valueLabel}</FieldLabel>
              <Input id={`tier-value-${i}`} type="number" min={1} max={type === "percent" ? 100 : undefined} step={type === "fixed" ? "0.01" : "1"} value={t.value} onChange={(e) => setRow(i, { value: e.target.value })} />
            </Field>
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove level ${i + 1}`} disabled={scope.tiers.length === 1} onClick={() => set({ tiers: scope.tiers.filter((_, j) => j !== i) })}>
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
        ))}
        <div>
          <Button type="button" variant="outline" size="sm" disabled={scope.tiers.length >= 10} onClick={() => set({ tiers: [...scope.tiers, { threshold: "", value: "" }] })}>
            <Plus className="size-4" aria-hidden /> Add a level
          </Button>
        </div>
      </div>
      <FieldDescription>
        The highest level the cart reaches applies, and each level must start higher than the one before. {scope.tierBy === "quantity" ? "Every unit counts, so three of the same product is three items. Add one level for a single offer." : ""}
      </FieldDescription>
    </div>
  );
}

/** Heading shown in the Create/Edit Summary card so code lists are never labelled "Automatic discount". */
export function discountSummaryHeading(code: string, usesCodeList: boolean): string {
  if (usesCodeList) return "Single-use code list";
  return code.trim() || "Automatic discount";
}

/** One-line benefit description shared by the Create and Edit Summary cards. */
export function discountSummaryBenefit({
  type,
  value,
  sym,
  scope,
  minSubtotal,
  usageLimit,
}: {
  type: DiscountType;
  value: string;
  sym: string;
  scope: ScopeState;
  minSubtotal: string;
  usageLimit: string;
}): string {
  let core: string;
  if (scope.tiersOn && (type === "percent" || type === "fixed")) {
    core = scope.tiers
      .map(
        (t) =>
          (scope.tierBy === "quantity" ? `Buy ${t.threshold || "?"}` : `Spend ${sym}${t.threshold || "?"}`) +
          `, get ${type === "percent" ? `${t.value || "?"}%` : `${sym}${t.value || "?"}`} off`,
      )
      .join(" · ");
  } else if (type === "free_shipping") {
    core = scope.maxShipping.trim() ? `Free shipping up to ${sym}${scope.maxShipping.trim()}` : "Free shipping";
  } else if (type === "buy_x_get_y") {
    const buy = scope.bxgy.trigger === "quantity" ? `Buy ${scope.bxgy.buyValue || "?"}` : `Spend ${sym}${scope.bxgy.buyValue || "?"}`;
    const eff =
      scope.bxgy.effect === "free"
        ? "free"
        : scope.bxgy.effect === "percent"
          ? `${scope.bxgy.effectValue || "?"}% off`
          : `for ${sym}${scope.bxgy.effectValue || "?"}`;
    core = `${buy}, get ${scope.bxgy.getQuantity || "?"} ${eff}`;
  } else if (type === "bundle") {
    core = `${scope.bundle.quantity || "?"} items for ${sym}${scope.bundle.price || "?"}`;
  } else if (type === "percent") {
    core = `${value || 0}% off`;
  } else {
    core = `${sym}${value || 0} off`;
  }
  const minPart = minSubtotal ? ` on orders over ${sym}${minSubtotal}` : "";
  const limitPart = usageLimit ? `, first ${usageLimit} uses` : "";
  return `${core}${minPart}${limitPart}.`;
}

/** Step two: which items (product discounts), tiers, the cap and sale items for goods discounts; shipping limits for free shipping. */
export function DiscountScopeCard({
  kind,
  type,
  sym,
  scope,
  onChange,
}: {
  kind: DiscountKind;
  type: DiscountType;
  sym: string;
  scope: ScopeState;
  onChange: (next: ScopeState) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const collections = useQuery({ ...orpc.admin.collections.list.queryOptions({ input: {} }), enabled: kind === "products" && scope.target === "collections" });
  const set = (patch: Partial<ScopeState>) => onChange({ ...scope, ...patch });

  if (kind === "bxgy" || kind === "bundle") {
    return (
      <>
        {kind === "bxgy" ? <BxgyCard sym={sym} value={scope.bxgy} onChange={(bxgy) => set({ bxgy })} /> : <BundleCard sym={sym} value={scope.bundle} onChange={(bundle) => set({ bundle })} />}
        <Card>
          <CardHeader>
            <CardTitle>Options</CardTitle>
          </CardHeader>
          <CardContent>
            <Field orientation="horizontal">
              <Checkbox id="discount-sale" checked={scope.excludeOnSale} onCheckedChange={(c) => set({ excludeOnSale: c === true })} />
              <FieldLabel htmlFor="discount-sale" className="font-normal">
                Leave out items that are already on sale
              </FieldLabel>
            </Field>
          </CardContent>
        </Card>
      </>
    );
  }
  if (kind === "shipping") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Shipping options</CardTitle>
        </CardHeader>
        <CardContent>
          <ShippingOptions sym={sym} scope={scope} set={set} />
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{kind === "products" ? "Applies to" : "Options"}</CardTitle>
        {kind === "products" ? <CardDescription>Only matching items in the cart get the discount.</CardDescription> : null}
      </CardHeader>
      <CardContent>
        <FieldGroup>
          {kind === "products" ? (
            <>
              <Field>
                <FieldLabel htmlFor="discount-target">Choose by</FieldLabel>
                <SimpleSelect
                  id="discount-target"
                  value={scope.target}
                  onChange={(v) => set({ target: v as ScopeState["target"] })}
                  options={[
                    { value: "all", label: "All products (entire catalog)" },
                    { value: "products", label: "Specific products" },
                    { value: "collections", label: "Specific collections" },
                  ]}
                />
                {scope.target === "all" ? (
                  <FieldDescription>
                    Every product counts. This is saved as an order discount{type === "fixed" ? ", so a fixed amount comes off once per order" : ""}.
                  </FieldDescription>
                ) : null}
              </Field>
              {scope.target === "all" ? null : scope.target === "products" ? (
                <Field>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel>Products ({scope.products.length})</FieldLabel>
                    <Button type="button" variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
                      {scope.products.length ? "Change products" : "Browse products"}
                    </Button>
                  </div>
                  {scope.products.length > 0 ? (
                    <ul className="grid gap-1">
                      {scope.products.map((p) => (
                        <li key={p.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1">
                          <span className="truncate">{p.title}</span>
                          <button type="button" aria-label={`Remove ${p.title}`} className="text-muted-foreground hover:text-foreground" onClick={() => set({ products: scope.products.filter((x) => x.id !== p.id) })}>
                            <X className="size-4" aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <FieldDescription>No products chosen yet.</FieldDescription>
                  )}
                  <ProductPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} selected={scope.products} onSave={(products) => set({ products: products.map((p) => ({ id: p.id, title: p.title })) })} />
                </Field>
              ) : (
                <Field>
                  <FieldLabel>Collections ({scope.collectionIds.length})</FieldLabel>
                  {collections.isLoading ? (
                    <FieldDescription>Loading collections…</FieldDescription>
                  ) : (collections.data ?? []).length === 0 ? (
                    <FieldDescription>You have no collections yet. Create one under Products, then come back.</FieldDescription>
                  ) : (
                    <ul className="grid max-h-56 gap-1 overflow-y-auto">
                      {(collections.data ?? []).map((c) => (
                        <li key={c.id}>
                          <label className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-muted/40">
                            <Checkbox
                              checked={scope.collectionIds.includes(c.id)}
                              onCheckedChange={(on) => set({ collectionIds: on ? [...scope.collectionIds, c.id] : scope.collectionIds.filter((x) => x !== c.id) })}
                            />
                            <span className="truncate">{c.title}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </Field>
              )}
            </>
          ) : null}

          <Field orientation="horizontal">
            <Checkbox id="discount-tiers" checked={scope.tiersOn} onCheckedChange={(c) => set({ tiersOn: c === true })} />
            <FieldLabel htmlFor="discount-tiers" className="font-normal">
              Buy more, save more, for example buy 3 and get 5% off (levels instead of one value)
            </FieldLabel>
          </Field>
          {scope.tiersOn ? <TierEditor type={type} sym={sym} scope={scope} set={set} /> : null}
          {scope.tiersOn && kind === "products" && scope.target !== "all" ? (
            <Field orientation="horizontal">
              <Checkbox id="discount-tier-eligible" checked={scope.countEligibleOnly} onCheckedChange={(c) => set({ countEligibleOnly: c === true })} />
              <FieldLabel htmlFor="discount-tier-eligible" className="font-normal">
                Count only the chosen items towards a level
              </FieldLabel>
            </Field>
          ) : null}

          {type === "percent" ? (
            <Field>
              <FieldLabel htmlFor="discount-cap">Maximum discount ({sym}, optional)</FieldLabel>
              <Input id="discount-cap" type="number" min={1} step="1" value={scope.maxDiscount} onChange={(e) => set({ maxDiscount: e.target.value })} placeholder="No maximum" />
              <FieldDescription>For example, 20% off up to {sym}500.</FieldDescription>
            </Field>
          ) : null}

          {kind === "products" && scope.target !== "all" && type === "fixed" ? (
            <Field orientation="horizontal">
              <Checkbox id="discount-once" checked={scope.oncePerOrder} onCheckedChange={(c) => set({ oncePerOrder: c === true })} />
              <FieldLabel htmlFor="discount-once" className="font-normal">
                Take the amount off once per order (otherwise it comes off every item)
              </FieldLabel>
            </Field>
          ) : null}

          <Field orientation="horizontal">
            <Checkbox id="discount-sale" checked={scope.excludeOnSale} onCheckedChange={(c) => set({ excludeOnSale: c === true })} />
            <FieldLabel htmlFor="discount-sale" className="font-normal">
              Leave out items that are already on sale
            </FieldLabel>
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
