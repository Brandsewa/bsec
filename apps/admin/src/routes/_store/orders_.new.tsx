import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Minus,
  Plus,
  Search,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PageContainer, PageHeader, PageSkeleton, toast } from "@bs/ui";
import { Alert } from "@bs/ui";
import { Badge } from "@bs/ui";
import { Button } from "@bs/ui";
import { Card, CardContent, CardHeader, CardTitle, InfoTip } from "@bs/ui";
import { ProductPickerDialog, type PickedVariant } from "../../components/order/product-picker-dialog.tsx";
import { DelhiveryRate, type DraftCourierQuote } from "../../components/order/delhivery-rate.tsx";
import { ProductThumb } from "../../components/order/product-thumb.tsx";
import { Checkbox, DatePicker } from "@bs/ui";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@bs/ui";
import { format, parseISO } from "date-fns";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@bs/ui";
import { Input } from "@bs/ui";
import { RadioGroup, RadioGroupItem } from "@bs/ui";
import { Textarea } from "@bs/ui";
import { orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { INDIAN_STATES, indianStateName } from "../../lib/india.ts";
import { money } from "../../components/order-parts.tsx";
import { formatMoney, currencySymbol } from "@bs/contracts/money";
import { useStoreCurrency } from "../../lib/use-store-currency.ts";
import { SimpleSelect } from "@bs/ui";
import { NewCustomerDialog } from "../../components/customers/new-customer-dialog.tsx";

export interface CreateOrderSearch {
  quoteId?: string | undefined;
}

export const Route = createFileRoute("/_store/orders_/new")({
  validateSearch: (raw: Record<string, unknown>): CreateOrderSearch => ({
    quoteId: typeof raw["quoteId"] === "string" ? raw["quoteId"] : undefined,
  }),
  pendingComponent: () => <PageSkeleton />,
  component: CreateOrderPage,
});

interface Line {
  /** Absent on a line prefilled from a quote. */
  productId?: string;
  imageUrl?: string | null;
  variantId: string;
  productTitle: string;
  variantTitle: string;
  originalPrice: number;
  effectivePrice: number;
  priceOverride?: number | undefined;
  priceOverrideReason?: string | undefined;
  quantity: number;
  trackInventory?: boolean;
}

interface SelectedCustomer {
  id: string;
  name: string;
  email: string;
  phone?: string | null | undefined;
}

/** A customer's saved address, as the customer detail returns it. */
interface SavedAddress {
  id: string;
  name: string;
  phone: string;
  line1: string;
  line2?: string | null | undefined;
  city: string;
  stateCode: string;
  pincode: string;
  type: string;
  isDefault: boolean;
}

interface AddressForm {
  fullName: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  pincode: string;
}

const EMPTY_ADDRESS: AddressForm = { fullName: "", line1: "", line2: "", city: "", state: "", pincode: "" };

function addressFromSaved(a: SavedAddress): AddressForm {
  return { fullName: a.name, line1: a.line1, line2: a.line2 ?? "", city: a.city, state: indianStateName(a.stateCode), pincode: /^\d{6}$/.test(a.pincode) ? a.pincode : "" };
}

function savedAddressLabel(a: SavedAddress): string {
  return [a.line1, a.city, a.pincode].filter(Boolean).join(", ") + (a.isDefault ? " (default)" : "");
}

function addressComplete(a: AddressForm): boolean {
  return Boolean(a.fullName.trim() && a.line1.trim() && a.city.trim() && a.state && /^\d{6}$/.test(a.pincode));
}

function addressPayload(a: AddressForm) {
  return {
    fullName: a.fullName.trim(),
    addressLine1: a.line1.trim(),
    ...(a.line2.trim() ? { addressLine2: a.line2.trim() } : {}),
    city: a.city.trim(),
    state: a.state,
    pincode: a.pincode,
    country: "IN",
  };
}

function CreateOrderPage() {
  const storeCurrency = useStoreCurrency();
  const sym = currencySymbol(storeCurrency);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { quoteId } = Route.useSearch();

  // Quote prefilling if navigated from Quotes workbench
  const quoteQuery = useQuery(
    orpc.admin.quotes.get.queryOptions({
      input: { id: quoteId ?? "" },
      enabled: Boolean(quoteId),
    }),
  );
  const [quotePrefilled, setQuotePrefilled] = useState(false);

  // Customer state (D6)
  const [selectedCustomer, setSelectedCustomer] = useState<SelectedCustomer | null>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const [showCustomerSearch, setShowCustomerSearch] = useState(false);
  const [showNewCustomerDialog, setShowNewCustomerDialog] = useState(false);

  // Address & Contacts
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [fullName, setFullName] = useState("");
  const [addressLine1, setAddressLine1] = useState("");
  const [addressLine2, setAddressLine2] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [pincode, setPincode] = useState("");
  // Billing is the shipping address unless the merchant says otherwise.
  const [billingSame, setBillingSame] = useState(true);
  const [billing, setBilling] = useState<AddressForm>(EMPTY_ADDRESS);
  // The linked customer's saved addresses, offered as a picker for shipping and billing.
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);

  // Products & Lines
  const [pickerOpen, setPickerOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);

  // Manual Discount (D3)
  const [hasDiscount, setHasDiscount] = useState(false);
  const [discountType, setDiscountType] = useState<"flat" | "percent">("flat");
  const [discountValue, setDiscountValue] = useState<string>("");
  const [discountReason, setDiscountReason] = useState("");

  // Shipping Override (D2)
  const [shippingChoice, setShippingChoice] = useState<"store" | "custom" | "courier">("store");
  const hasShippingOverride = shippingChoice === "custom";
  const [courierQuote, setCourierQuote] = useState<DraftCourierQuote | null>(null);
  const [shippingOverrideRupees, setShippingOverrideRupees] = useState("");
  const [shippingOverrideReason, setShippingOverrideReason] = useState("");
  const [shippingMethod, setShippingMethod] = useState<string>("");

  // Payment Outcome (D4)
  const [paymentOutcome, setPaymentOutcome] = useState<"paid" | "pending" | "due" | "cod">("pending");
  const [paymentReference, setPaymentReference] = useState("");

  // Owner, 2026-12-14: where the sale happened; staff-entered orders are usually in person.
  const [channel, setChannel] = useState<"online" | "offline">("offline");

  // Back-dating: a past date records a sale that already happened.
  const [today] = useState(() => new Date().toLocaleDateString("en-CA")); // YYYY-MM-DD in the local time zone
  const [orderDate, setOrderDate] = useState(today);
  const [deductStock, setDeductStock] = useState(false);
  const [alreadyDelivered, setAlreadyDelivered] = useState(true);
  const backdated = orderDate !== "" && orderDate < today;

  // Metadata: Notes & Tags (D5)
  const [notes, setNotes] = useState("");
  const [tagsInput, setTagsInput] = useState("");

  // Store payment config for COD availability
  const paymentStatus = useQuery(orpc.admin.payments.get.queryOptions());
  const isCodEnabled = paymentStatus.data?.cod.enabled ?? false;

  const customerResults = useQuery(
    orpc.admin.customers.list.queryOptions({
      input: { limit: 5, search: customerSearch.trim() },
      enabled: showCustomerSearch && customerSearch.trim().length > 0,
    }),
  );

  useEffect(() => {
    if (!quoteQuery.data || quotePrefilled) return;
    const q = quoteQuery.data;
    const timer = setTimeout(() => {
      setEmail(q.email);
      setPhone(q.phone ?? "");
      setFullName(q.name);
      if (q.customerId) {
        setSelectedCustomer({
          id: q.customerId,
          name: q.name,
          email: q.email,
          phone: q.phone,
        });
      }
      if (q.variantId) {
        setLines([
          {
            variantId: q.variantId,
            productTitle: q.productTitle,
            variantTitle: q.variantTitle ?? "Default",
            originalPrice: 0,
            effectivePrice: q.quotedTotal ? Math.round(q.quotedTotal / q.quantity) : 0,
            priceOverride: q.quotedTotal ? Math.round(q.quotedTotal / q.quantity) : undefined,
            priceOverrideReason: `Quote ${q.number}`,
            quantity: q.quantity,
          },
        ]);
      }
      if (q.message) {
        setNotes(`Quote request ${q.number}: ${q.message}`);
      }
      setQuotePrefilled(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [quoteQuery.data, quotePrefilled]);

  // Estimate order calculation (D1, D2, D3)
  const numDiscountVal = Number(discountValue) || 0;
  const numShippingOverride = Number(shippingOverrideRupees) || 0;

  const quoteItems = lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity }));
  const paymentMode = paymentOutcome === "cod" ? ("COD" as const) : ("Prepaid" as const);
  const quoteKey = JSON.stringify([quoteItems, pincode, paymentMode]);
  const courierQuoteId = shippingChoice === "courier" && courierQuote?.forKey === quoteKey ? courierQuote.id : undefined;
  const courierApp = useQuery(orpc.admin.delhivery.draftOptions.queryOptions({ input: { items: [] } }));

  const estimateInput = {
    items: lines.map((l) => ({
      variantId: l.variantId,
      quantity: l.quantity,
      ...(l.priceOverride != null ? { unitPriceOverride: l.priceOverride } : {}),
    })),
    shippingAddress: {
      state: state || undefined,
      city: city || undefined,
      pincode: pincode || undefined,
    },
    manualDiscount:
      hasDiscount && numDiscountVal > 0
        ? {
            type: discountType,
            value: discountType === "flat" ? Math.round(numDiscountVal * 100) : numDiscountVal,
          }
        : undefined,
    shippingOverride:
      hasShippingOverride && numShippingOverride >= 0
        ? {
            amount: Math.round(numShippingOverride * 100),
          }
        : undefined,
    shippingMethod: shippingChoice === "store" && shippingMethod ? shippingMethod : undefined,
    courierQuoteId,
  };

  const estimate = useQuery(
    orpc.admin.orders.estimateDraft.queryOptions({
      input: estimateInput,
      enabled: lines.length > 0,
    }),
  );

  // Create Draft Mutation
  const create = useMutation(
    orpc.admin.orders.createDraft.mutationOptions({
      onSuccess: (res) => {
        toast.success(`Draft order ${res.orderNumber} created.`);
        void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.list.key() });
        void navigate({ to: "/orders/$orderId", params: { orderId: res.orderId } });
      },
    }),
  );

  function addProducts(picked: PickedVariant[]) {
    setLines((cur) => [
      ...cur,
      ...picked.filter((p) => !cur.some((x) => x.variantId === p.variantId)).map((p) => ({ ...p, quantity: 1, effectivePrice: p.originalPrice })),
    ]);
  }

  function setQty(variantId: string, quantity: number) {
    setLines((cur) =>
      quantity < 1 ? cur.filter((x) => x.variantId !== variantId) : cur.map((x) => (x.variantId === variantId ? { ...x, quantity } : x)),
    );
  }

  function setLinePriceOverride(variantId: string, overrideRupees: string, reason: string) {
    const num = overrideRupees.trim() === "" ? undefined : Math.round(Number(overrideRupees) * 100);
    setLines((cur) =>
      cur.map((x) => {
        if (x.variantId !== variantId) return x;
        if (num === undefined || Number.isNaN(num)) {
          return {
            ...x,
            priceOverride: undefined,
            priceOverrideReason: undefined,
            effectivePrice: x.originalPrice,
          };
        }
        return {
          ...x,
          priceOverride: num,
          priceOverrideReason: reason,
          effectivePrice: num,
        };
      }),
    );
  }

  function applyShipping(a: AddressForm) {
    setFullName(a.fullName);
    setAddressLine1(a.line1);
    setAddressLine2(a.line2);
    setCity(a.city);
    setState(a.state);
    setPincode(a.pincode);
  }

  // Only the latest pick may fill the form: a slow answer for an earlier customer must not overwrite the new one.
  const pickToken = useRef(0);

  async function selectCustomer(cust: SelectedCustomer) {
    const token = ++pickToken.current;
    setSelectedCustomer(cust);
    setShowCustomerSearch(false);
    setSavedAddresses([]);
    // Owner, 2026-12-17: switching customer starts from a clean form, so nothing of the previous customer (phone, name or
    // address) stays behind when the new one has none on file.
    setEmail(cust.email);
    setPhone(cust.phone ?? "");
    applyShipping({ ...EMPTY_ADDRESS, fullName: cust.name ?? "" });
    setBillingSame(true);
    setBilling(EMPTY_ADDRESS);
    // Owner, 2026-12-14: picking a customer also fills the phone and their saved address, not only name and email.
    try {
      const detail = await queryClient.fetchQuery(orpc.admin.customers.get.queryOptions({ input: { id: cust.id } }));
      if (token !== pickToken.current) return;
      const addresses = detail.addresses.toSorted((a, b) => Number(b.isDefault) - Number(a.isDefault));
      setSavedAddresses(addresses);
      const first = addresses[0];
      const phoneOnFile = detail.customer.phone || first?.phone;
      if (phoneOnFile) setPhone(phoneOnFile);
      if (first) {
        const filled = addressFromSaved(first);
        // The name on the saved address wins, then the customer's own.
        applyShipping({ ...filled, fullName: filled.fullName.trim() || detail.customer.name || cust.name || "" });
      }
    } catch (e) {
      if (token !== pickToken.current) return;
      // The order can still be typed in by hand.
      toast.error(`Could not load the customer's saved addresses: ${errorMessage(e)}`);
    }
  }

  function clearCustomer() {
    pickToken.current++;
    setSelectedCustomer(null);
    setSavedAddresses([]);
  }

  const savedAddressOptions = savedAddresses.map((a) => ({ value: a.id, label: savedAddressLabel(a) }));

  // Validation
  const hasLinePriceOverrideError = lines.some(
    (l) => l.priceOverride != null && (!l.priceOverrideReason || !l.priceOverrideReason.trim()),
  );
  const hasDiscountError =
    hasDiscount && (numDiscountVal <= 0 || !discountReason.trim());
  const hasShippingOverrideError =
    hasShippingOverride && (!shippingOverrideReason.trim() || numShippingOverride > 10000);

  const ready =
    email.trim() &&
    phone.trim().length >= 5 &&
    fullName.trim() &&
    addressLine1.trim() &&
    city.trim() &&
    state &&
    /^\d{6}$/.test(pincode) &&
    (billingSame || addressComplete(billing)) &&
    lines.length > 0 &&
    !hasLinePriceOverrideError &&
    !hasDiscountError &&
    !hasShippingOverrideError &&
    (shippingChoice !== "courier" || !!courierQuoteId) &&
    orderDate !== "" &&
    orderDate <= today;

  function submit() {
    if (!ready) return;

    const parsedTags = tagsInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    create.mutate({
      customerId: selectedCustomer?.id ?? null,
      email: email.trim(),
      phone: phone.trim(),
      shippingAddress: {
        fullName: fullName.trim(),
        addressLine1: addressLine1.trim(),
        ...(addressLine2.trim() ? { addressLine2: addressLine2.trim() } : {}),
        city: city.trim(),
        state,
        pincode,
        country: "IN",
      },
      billingAddress: billingSame ? addressPayload({ fullName, line1: addressLine1, line2: addressLine2, city, state, pincode }) : addressPayload(billing),
      items: lines.map((l) => ({
        variantId: l.variantId,
        quantity: l.quantity,
        ...(l.priceOverride != null ? { unitPriceOverride: l.priceOverride } : {}),
        ...(l.priceOverrideReason ? { unitPriceOverrideReason: l.priceOverrideReason } : {}),
      })),
      manualDiscount:
        hasDiscount && numDiscountVal > 0
          ? {
              type: discountType,
              value: discountType === "flat" ? Math.round(numDiscountVal * 100) : numDiscountVal,
              reason: discountReason.trim(),
            }
          : undefined,
      shippingOverride:
        hasShippingOverride
          ? {
              amount: Math.round(numShippingOverride * 100),
              reason: shippingOverrideReason.trim(),
            }
          : undefined,
      shippingMethod: shippingChoice === "store" && shippingMethod ? shippingMethod : undefined,
      courierQuoteId,
      paymentOutcome,
      paymentReference: paymentOutcome === "paid" && paymentReference.trim() ? paymentReference.trim() : undefined,
      channel,
      notes: notes.trim() || undefined,
      tags: parsedTags.length > 0 ? parsedTags : undefined,
      quoteId: quoteId || undefined,
      ...(backdated ? { orderDate, deductStock, alreadyDelivered } : {}),
    });
  }

  // Summary computed amounts
  const est = estimate.data;
  const fallbackSubtotal = lines.reduce((sum, l) => sum + l.effectivePrice * l.quantity, 0);
  const displaySubtotal = est?.subtotal ?? fallbackSubtotal;
  const displayDiscount = est?.discountTotal ?? 0;
  const displayShipping = est?.shippingTotal ?? 0;
  const displayTax = est?.tax.totalTax ?? 0;
  const codFeePaise = paymentOutcome === "cod" ? (paymentStatus.data?.cod.feePaise ?? 0) : 0;
  const displayGrandTotal = (est?.grandTotal ?? displaySubtotal) + codFeePaise;

  return (
    <PageContainer>
      <PageHeader
        back={{ href: "/orders", label: "Orders" }}
        title="Create order"
        description="Build an order for a customer without storefront checkout. Full parity with discounts, tax rules, inventory reservation, and payment options."
      />

      <form
        className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="grid gap-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-1.5">
                <label htmlFor="order-date">Order date</label>
                <InfoTip>Keep today for a new order. Pick a past date to record a sale that already happened.</InfoTip>
              </CardTitle>
              <DatePicker
                id="order-date"
                className="min-w-44"
                min={new Date(2000, 0, 1)}
                max={parseISO(today)}
                value={parseISO(orderDate)}
                onChange={(d) => { if (d) setOrderDate(format(d, "yyyy-MM-dd")); }}
              />
            </CardHeader>
            <CardContent>
              <Field orientation="horizontal" className="justify-between">
                <span className="flex items-center gap-1.5">
                  <FieldLabel htmlFor="order-channel">Sales channel</FieldLabel>
                  <InfoTip>POS / Offline for a sale made in person or over the phone. Online for an order moved from your old website. Reports can be split by channel.</InfoTip>
                </span>
                <SimpleSelect
                  id="order-channel"
                  className="w-44"
                  value={channel}
                  onChange={(v) => setChannel(v === "online" ? "online" : "offline")}
                  options={[
                    { value: "offline", label: "POS / Offline" },
                    { value: "online", label: "Online" },
                  ]}
                />
              </Field>
            </CardContent>
            {backdated ? (
              <CardContent className="grid gap-3">
                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  <label className="flex cursor-pointer items-center gap-2 text-foreground">
                    <Checkbox checked={alreadyDelivered} onCheckedChange={(v) => setAlreadyDelivered(Boolean(v))} />
                    The customer has already received it
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-foreground">
                    <Checkbox checked={deductStock} onCheckedChange={(v) => setDeductStock(Boolean(v))} />
                    Also take these items out of today&apos;s stock
                  </label>
                </div>
                <p className="rounded-md bg-muted px-3 py-2 text-muted-foreground">
                  Sales and finance reports count the order on this date. Tax uses your current rates, an invoice created now is dated today, and the customer is not messaged.
                </p>
              </CardContent>
            ) : null}
          </Card>

          {/* Customer Selection & Inline Creation (D6) */}
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-1.5">
                Customer
                <InfoTip>Link to an existing customer or create a new guest profile.</InfoTip>
              </CardTitle>
              <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
                {selectedCustomer ? null : (
                  <div
                    className="relative min-w-0 flex-1 sm:max-w-72"
                    onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setShowCustomerSearch(false); }}
                    onKeyDown={(e) => { if (e.key === "Escape") setShowCustomerSearch(false); }}
                  >
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                    <Input
                      aria-label="Search existing customers"
                      className="h-8 pl-8"
                      placeholder="Search name, email or phone"
                      autoComplete="off"
                      value={customerSearch}
                      onFocus={() => setShowCustomerSearch(true)}
                      onChange={(e) => {
                        setCustomerSearch(e.target.value);
                        setShowCustomerSearch(true);
                      }}
                    />
                    {showCustomerSearch && customerResults.data && customerResults.data.items.length > 0 ? (
                      <div className="absolute top-full right-0 left-0 z-20 mt-1 max-h-64 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-md">
                        {customerResults.data.items.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className="flex w-full items-center justify-between gap-2 rounded p-2 text-left hover:bg-muted"
                            onClick={() => void selectCustomer({ id: c.id, name: c.name, email: c.email, phone: c.phone })}
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground">{c.name || c.email}</p>
                              <p className="truncate text-muted-foreground">{c.email} {c.phone ? `· ${c.phone}` : ""}</p>
                            </div>
                            <span className="text-primary">Select</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )}
                <Button type="button" variant="outline" size="sm" onClick={() => setShowNewCustomerDialog(true)}>
                  <UserPlus className="mr-1.5 size-3.5" /> New customer
                </Button>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4">
              {selectedCustomer ? (
                <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 p-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-foreground">{selectedCustomer.name || "Customer"}</p>
                      <Badge variant="outline" className="text-[10px]">Linked</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{selectedCustomer.email} {selectedCustomer.phone ? `· ${selectedCustomer.phone}` : ""}</p>
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={clearCustomer}>
                    <X className="mr-1 size-3" /> Change
                  </Button>
                </div>
              ) : null}

              {/* Shipping Address Inputs */}
              <FieldGroup>
                {savedAddressOptions.length > 1 ? (
                  <Field>
                    <FieldLabel htmlFor="order-saved-shipping">Saved address for shipping</FieldLabel>
                    <SimpleSelect
                      id="order-saved-shipping"
                      value=""
                      onChange={(id) => {
                        const a = savedAddresses.find((x) => x.id === id);
                        if (a) applyShipping(addressFromSaved(a));
                      }}
                      placeholder="Choose a saved address"
                      options={savedAddressOptions}
                    />
                  </Field>
                ) : null}
                <Field>
                  <FieldLabel htmlFor="order-name">Customer name *</FieldLabel>
                  <Input id="order-name" required autoComplete="off" value={fullName} onChange={(e) => setFullName(e.target.value)} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="order-email">Customer email *</FieldLabel>
                    <Input
                      id="order-email"
                      type="email"
                      required
                      autoComplete="off"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="customer@example.com"
                    />
                  </Field>
                  <Field>
                    <div className="flex items-center gap-1.5">
                      <FieldLabel htmlFor="order-phone">Phone number *</FieldLabel>
                      <InfoTip>Include the country code if the number is not Indian.</InfoTip>
                    </div>
                    <Input
                      id="order-phone"
                      type="tel"
                      required
                      autoComplete="off"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98XXXXXXXX"
                    />
                  </Field>
                </div>
                <Field>
                  <FieldLabel htmlFor="order-line1">Address line 1 *</FieldLabel>
                  <Input id="order-line1" required value={addressLine1} onChange={(e) => setAddressLine1(e.target.value)} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="order-line2">Apartment, suite, etc. (optional)</FieldLabel>
                  <Input id="order-line2" value={addressLine2} onChange={(e) => setAddressLine2(e.target.value)} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field>
                    <FieldLabel htmlFor="order-city">City *</FieldLabel>
                    <Input id="order-city" required value={city} onChange={(e) => setCity(e.target.value)} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="order-state">State *</FieldLabel>
                    <SimpleSelect
                      id="order-state"
                      value={state}
                      onChange={setState}
                      placeholder="Select state"
                      options={INDIAN_STATES.map((s) => ({ value: s, label: s }))}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="order-pincode">PIN code *</FieldLabel>
                    <Input
                      id="order-pincode"
                      required
                      inputMode="numeric"
                      maxLength={6}
                      pattern="\d{6}"
                      value={pincode}
                      onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
                      placeholder="6 digits"
                    />
                  </Field>
                </div>
                <Field orientation="horizontal">
                  <Checkbox id="order-billing-same" checked={billingSame} onCheckedChange={(v) => setBillingSame(v === true)} />
                  <FieldLabel htmlFor="order-billing-same" className="font-normal">Billing address is the same as shipping</FieldLabel>
                </Field>
                {billingSame ? null : (
                  <BillingAddressFields value={billing} onChange={setBilling} savedOptions={savedAddressOptions} onPickSaved={(id) => {
                    const a = savedAddresses.find((x) => x.id === id);
                    if (a) setBilling(addressFromSaved(a));
                  }} />
                )}
              </FieldGroup>
            </CardContent>
          </Card>

          {/* Products Section */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-1.5">
                Products
                <InfoTip>A line price can be changed for this order, with a reason.</InfoTip>
              </CardTitle>
              <Button type="button" variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
                <Plus className="size-3.5" aria-hidden /> Add products
              </Button>
            </CardHeader>
            <CardContent>
              {lines.length > 0 ? (
                <div className="divide-y divide-border rounded-lg border border-border" aria-label="Order items">
                  {lines.map((l) => (
                    <LineItemRow
                      key={l.variantId}
                      line={l}
                      onSetQty={(qty) => setQty(l.variantId, qty)}
                      onSetPriceOverride={(price, reason) => setLinePriceOverride(l.variantId, price, reason)}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground">No products added yet.</p>
              )}
            </CardContent>
          </Card>

          {/* Adjustments: Discounts (D3) & Shipping Override (D2) */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                Discounts and shipping
                <InfoTip>Set manual order-level adjustments or choose shipping methods.</InfoTip>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              {/* Manual Discount (D3) */}
              <div className="rounded-lg border border-border p-3">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="chk-discount"
                    checked={hasDiscount}
                    onCheckedChange={(checked) => setHasDiscount(Boolean(checked))}
                  />
                  <label htmlFor="chk-discount" className="cursor-pointer font-medium text-foreground">
                    Apply manual order discount
                  </label>
                </div>
                {hasDiscount ? (
                  <div className="mt-3 grid gap-3 pl-6 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="discount-type">Discount type</FieldLabel>
                      <SimpleSelect
                        id="discount-type"
                        value={discountType}
                        onChange={(v) => setDiscountType(v as "flat" | "percent")}
                        options={[
                          { value: "flat", label: `Flat amount (${sym})` },
                          { value: "percent", label: "Percentage (%)" },
                        ]}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="discount-val">
                        {discountType === "flat" ? `Amount in ${sym} *` : "Percentage (%) *"}
                      </FieldLabel>
                      <Input
                        id="discount-val"
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        max={discountType === "percent" ? "100" : undefined}
                        value={discountValue}
                        onChange={(e) => setDiscountValue(e.target.value)}
                        placeholder={discountType === "flat" ? "500" : "10"}
                      />
                    </Field>
                    <Field className="sm:col-span-2">
                      <FieldLabel htmlFor="discount-reason">Reason for discount *</FieldLabel>
                      <Input
                        id="discount-reason"
                        required={hasDiscount}
                        value={discountReason}
                        onChange={(e) => setDiscountReason(e.target.value)}
                        placeholder="e.g. VIP goodwill, negotiated phone quote, clearance"
                      />
                      <FieldDescription>Required for financial audit logs.</FieldDescription>
                    </Field>
                  </div>
                ) : null}
              </div>

              {/* Shipping (D2) */}
              <div className="rounded-lg border border-border p-3">
                <div className="flex items-center gap-1.5 font-medium text-foreground">
                  Shipping
                  <InfoTip>Store rates apply automatically based on the address. You can set your own amount, or use a courier's rate.</InfoTip>
                </div>
                <RadioGroup value={shippingChoice} onValueChange={(v) => setShippingChoice(v === "custom" || v === "courier" ? v : "store")} className="mt-2 flex flex-wrap gap-4">
                  <label className="flex cursor-pointer items-center gap-2">
                    <RadioGroupItem value="store" /> Store rates
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <RadioGroupItem value="custom" /> Custom amount (max {formatMoney(1000000, storeCurrency)})
                  </label>
                  {courierApp.data?.available && storeCurrency === "INR" ? (
                    <label className="flex cursor-pointer items-center gap-2">
                      <RadioGroupItem value="courier" /> Ship by Delhivery
                    </label>
                  ) : null}
                </RadioGroup>

                {hasShippingOverride ? (
                  <div className="mt-3 grid gap-3 pl-6 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="ship-override-amount">Custom shipping in {sym} *</FieldLabel>
                      <Input
                        id="ship-override-amount"
                        type="number"
                        min="0"
                        max="10000"
                        value={shippingOverrideRupees}
                        onChange={(e) => setShippingOverrideRupees(e.target.value)}
                        placeholder="0 for free shipping"
                      />
                    </Field>
                    <Field className="sm:col-span-2">
                      <FieldLabel htmlFor="ship-override-reason">Reason for override *</FieldLabel>
                      <Input
                        id="ship-override-reason"
                        required={hasShippingOverride}
                        value={shippingOverrideReason}
                        onChange={(e) => setShippingOverrideReason(e.target.value)}
                        placeholder="e.g. Local pickup, bulk freight waiver, urgent courier charge"
                      />
                      <FieldDescription>Required for financial audit logs.</FieldDescription>
                    </Field>
                  </div>
                ) : shippingChoice === "courier" ? (
                  <div className="mt-3">
                    <DelhiveryRate items={quoteItems} pincode={pincode} paymentMode={paymentMode} quoteKey={quoteKey} quote={courierQuote} onQuote={setCourierQuote} money={(p) => money(p)} />
                  </div>
                ) : est?.availableShippingRates && est.availableShippingRates.length > 0 ? (
                  <div className="mt-3 grid gap-2 pl-6">
                    <FieldLabel>Shipping method</FieldLabel>
                    <RadioGroup
                      value={shippingMethod || (est.availableShippingRates[0]?.method ?? "")}
                      onValueChange={setShippingMethod}
                      className="gap-2"
                    >
                      {est.availableShippingRates.map((r) => (
                        <label
                          key={r.method}
                          className="flex cursor-pointer items-center justify-between rounded-md border border-border p-2.5 hover:bg-muted/50"
                        >
                          <div className="flex items-center gap-2">
                            <RadioGroupItem value={r.method} />
                            <span className="font-medium text-foreground">{r.title}</span>
                            {r.estimatedDays ? <span className="text-muted-foreground">({r.estimatedDays})</span> : null}
                          </div>
                          <span className="font-semibold">{money(r.amount)}</span>
                        </label>
                      ))}
                    </RadioGroup>
                  </div>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {/* Payment Outcome Selection (D4) */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                Payment terms
                <InfoTip>Choose how payment is handled for this draft order.</InfoTip>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              <RadioGroup
                value={paymentOutcome}
                onValueChange={(v) => setPaymentOutcome(v as "paid" | "pending" | "due" | "cod")}
                className="gap-3"
              >
                <PaymentOption value="pending" title="Payment pending (pay link)" info="Creates the order as pending and reserves stock. The customer receives a link to pay online." />

                <PaymentOption value="due" title="Payment due (no link sent)" info="Creates the order with payment marked as due and reserves stock. Nothing is sent to the customer. Mark it paid from the order page when the money arrives." />

                <PaymentOption value="paid" title="Payment received (mark paid now)" info="Mark it as already paid (cash, bank transfer, external POS). Commits stock and updates the customer's spend.">
                  {paymentOutcome === "paid" ? (
                    <Input
                      aria-label="Payment reference"
                      placeholder="Optional reference / UTR / receipt number"
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      className="mt-2.5 h-8 text-xs"
                    />
                  ) : null}
                </PaymentOption>

                {isCodEnabled ? (
                  <PaymentOption value="cod" title="Cash on delivery (COD)" info="Collected on delivery. The store's standard COD fee applies." />
                ) : null}
              </RadioGroup>
            </CardContent>
          </Card>

          {/* Internal Notes & Tags (D5) */}
          <Card>
            <CardHeader>
              <CardTitle>Order notes and tags</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <Field>
                <FieldLabel htmlFor="order-notes">Staff notes (internal only)</FieldLabel>
                <Textarea
                  id="order-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Notes for fulfillment or team reference..."
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="order-tags">Order tags</FieldLabel>
                <Input
                  id="order-tags"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="vip, phone-order, b2b (comma-separated)"
                />
              </Field>
            </CardContent>
          </Card>
        </div>

        {/* Sticky Summary Card */}
        <div className="grid gap-4 lg:sticky lg:top-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Summary</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {lines.length > 0 ? (
                <ul className="grid gap-2 border-b border-border pb-3">
                  {lines.map((l) => (
                    <li key={l.variantId} className="flex items-center gap-3">
                      <ProductThumb src={l.imageUrl} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-foreground">{l.productTitle}</p>
                        <p className="text-muted-foreground">{l.variantTitle} · {money(l.effectivePrice)} × {l.quantity}</p>
                      </div>
                      <span className="text-foreground tabular-nums">{money(l.effectivePrice * l.quantity)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Items ({lines.reduce((n, l) => n + l.quantity, 0)})</span>
                <span className="text-foreground">{money(displaySubtotal)}</span>
              </div>

              {displayDiscount > 0 ? (
                <div className="flex items-center justify-between text-sm text-emerald-600 dark:text-emerald-400">
                  <span>Discount</span>
                  <span>- {money(displayDiscount)}</span>
                </div>
              ) : null}

              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Shipping</span>
                <span className="text-foreground">{displayShipping === 0 ? "Free" : money(displayShipping)}</span>
              </div>

              {/* GST Tax Breakdown (D1) */}
              <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
                <div className="flex items-center justify-between font-medium text-foreground">
                  <span>{est?.tax.lines ? "Tax" : "GST Tax"}</span>
                  <span>{money(displayTax)}</span>
                </div>
                {est?.tax ? (
                  <div className="mt-1 grid gap-0.5 text-muted-foreground">
                    {est.tax.lines ? (
                      est.tax.lines.map((l, i) => (
                        <div key={i} className="flex justify-between">
                          <span>{`${l.name} ${l.rateBps / 100}%`}</span>
                          <span>{money(l.amount)}</span>
                        </div>
                      ))
                    ) : est.tax.isInterState ? (
                      <div className="flex justify-between">
                        <span>IGST</span>
                        <span>{money(est.tax.igst)}</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex justify-between">
                          <span>CGST</span>
                          <span>{money(est.tax.cgst)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>SGST</span>
                          <span>{money(est.tax.sgst)}</span>
                        </div>
                      </>
                    )}
                  </div>
                ) : null}
              </div>

              {codFeePaise > 0 ? (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">COD Fee</span>
                  <span className="text-foreground">{money(codFeePaise)}</span>
                </div>
              ) : null}

              <div className="border-t border-border pt-2 flex items-center justify-between font-semibold text-base text-foreground">
                <span>Total</span>
                <span>{money(displayGrandTotal)}</span>
              </div>

              {create.isError ? <Alert variant="destructive">{errorMessage(create.error)}</Alert> : null}
              {hasLinePriceOverrideError ? (
                <p className="text-xs text-destructive">Every line price override requires a reason.</p>
              ) : null}
              {hasDiscountError ? (
                <p className="text-xs text-destructive">Manual discount requires a reason and amount.</p>
              ) : null}
              {hasShippingOverrideError ? (
                <p className="text-xs text-destructive">Shipping override requires a reason (max {formatMoney(1000000, storeCurrency)}).</p>
              ) : null}

              <Button type="submit" size="lg" disabled={!ready || create.isPending} className="w-full">
                {create.isPending ? "Creating order..." : "Create order"}
              </Button>
              <Button type="button" variant="ghost" size="sm" nativeButton={false} render={<Link to="/orders" />}>
                Cancel
              </Button>
            </CardContent>
          </Card>
        </div>
      </form>

      <ProductPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        addedVariantIds={new Set(lines.map((l) => l.variantId))}
        addedProductIds={new Set(lines.flatMap((l) => (l.productId ? [l.productId] : [])))}
        onAdd={addProducts}
      />

      {/* Inline Create Customer Dialog */}
      <NewCustomerDialog
        open={showNewCustomerDialog}
        onOpenChange={setShowNewCustomerDialog}
        onCreated={(cust, addr) => {
          setSelectedCustomer(cust);
          setSavedAddresses([]);
          setEmail(cust.email);
          if (cust.phone) setPhone(cust.phone);
          if (cust.name) setFullName(cust.name);
          if (addr) {
            setAddressLine1(addr.line1);
            if (addr.line2) setAddressLine2(addr.line2);
            setCity(addr.city);
            setState(addr.state);
            setPincode(addr.pincode);
          }
        }}
      />
    </PageContainer>
  );
}

/** The billing address when it differs from shipping (a business buyer, a gift). */
function BillingAddressFields({
  value,
  onChange,
  savedOptions,
  onPickSaved,
}: {
  value: AddressForm;
  onChange: (next: AddressForm) => void;
  savedOptions: Array<{ value: string; label: string }>;
  onPickSaved: (id: string) => void;
}) {
  const set = (k: keyof AddressForm) => (v: string) => onChange({ ...value, [k]: v });
  return (
    <fieldset className="grid gap-4 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium text-foreground">Billing address</legend>
      {savedOptions.length > 0 ? (
        <Field>
          <FieldLabel htmlFor="billing-saved">Saved address for billing</FieldLabel>
          <SimpleSelect id="billing-saved" value="" onChange={onPickSaved} placeholder="Choose a saved address" options={savedOptions} />
        </Field>
      ) : null}
      <Field>
        <FieldLabel htmlFor="billing-name">Name *</FieldLabel>
        <Input id="billing-name" required autoComplete="off" value={value.fullName} onChange={(e) => set("fullName")(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="billing-line1">Address line 1 *</FieldLabel>
        <Input id="billing-line1" required autoComplete="off" value={value.line1} onChange={(e) => set("line1")(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="billing-line2">Apartment, suite, etc. (optional)</FieldLabel>
        <Input id="billing-line2" autoComplete="off" value={value.line2} onChange={(e) => set("line2")(e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor="billing-city">City *</FieldLabel>
          <Input id="billing-city" required autoComplete="off" value={value.city} onChange={(e) => set("city")(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="billing-state">State *</FieldLabel>
          <SimpleSelect id="billing-state" value={value.state} onChange={set("state")} placeholder="Select state" options={INDIAN_STATES.map((st) => ({ value: st, label: st }))} />
        </Field>
        <Field>
          <FieldLabel htmlFor="billing-pincode">PIN code *</FieldLabel>
          <Input
            id="billing-pincode"
            required
            inputMode="numeric"
            maxLength={6}
            pattern="\d{6}"
            autoComplete="off"
            value={value.pincode}
            onChange={(e) => set("pincode")(e.target.value.replace(/\D/g, ""))}
            placeholder="6 digits"
          />
        </Field>
      </div>
    </fieldset>
  );
}

/** One payment choice. The info button sits outside the label so opening it never changes the choice. */
function PaymentOption({ value, title, info, children }: { value: string; title: string; info: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex items-center gap-1.5">
        <label className="flex cursor-pointer items-center gap-3 font-medium text-foreground">
          <RadioGroupItem value={value} />
          {title}
        </label>
        <InfoTip>{info}</InfoTip>
      </div>
      {children}
    </div>
  );
}

/** Individual Line item row with quantity adjuster and price override */
function LineItemRow({
  line,
  onSetQty,
  onSetPriceOverride,
}: {
  line: Line;
  onSetQty: (qty: number) => void;
  onSetPriceOverride: (priceRupees: string, reason: string) => void;
}) {
  const storeCurrency = useStoreCurrency();
  const sym = currencySymbol(storeCurrency);
  const [open, setOpen] = useState(false);
  const [overrideInput, setOverrideInput] = useState("");
  const [reasonInput, setReasonInput] = useState("");
  const isOverridden = line.priceOverride != null;

  function openDialog() {
    setOverrideInput(line.priceOverride != null ? (line.priceOverride / 100).toFixed(2) : "");
    setReasonInput(line.priceOverrideReason ?? "");
    setOpen(true);
  }

  function apply(price: string, reason: string) {
    onSetPriceOverride(price, reason);
    setOpen(false);
  }

  return (
    <div className="grid gap-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <ProductThumb src={line.imageUrl} />
          <div className="min-w-0">
            <p className="font-medium text-foreground">{line.productTitle}</p>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span>{line.variantTitle}</span>
              <span>·</span>
              <span className={isOverridden ? "line-through" : ""}>{money(line.originalPrice, storeCurrency)}</span>
              {isOverridden ? (
                <Badge variant="outline" className="text-amber-600 dark:text-amber-400 font-mono text-[10px]">
                  {money(line.effectivePrice, storeCurrency)}
                </Badge>
              ) : null}
            </div>
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-destructive"
            aria-label={`Remove ${line.productTitle}`}
            onClick={() => onSetQty(0)}
          >
            <Trash2 className="size-3.5" />
          </Button>
          <Button type="button" variant="outline" size="icon" className="size-7" aria-label={`Decrease ${line.productTitle} quantity`} onClick={() => onSetQty(line.quantity - 1)}>
            <Minus className="size-3" />
          </Button>
          <span className="w-6 text-center text-sm font-medium tabular-nums" aria-live="polite">
            {line.quantity}
          </span>
          <Button type="button" variant="outline" size="icon" className="size-7" aria-label={`Increase ${line.productTitle} quantity`} onClick={() => onSetQty(line.quantity + 1)}>
            <Plus className="size-3" />
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3">
        <button type="button" className="cursor-pointer text-xs text-primary hover:underline" onClick={openDialog}>
          {isOverridden ? "Edit price override" : "Override price"}
        </button>
        <span className="font-semibold text-foreground tabular-nums">{money(line.effectivePrice * line.quantity, storeCurrency)}</span>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Override price</DialogTitle>
            <DialogDescription>
              {line.productTitle} ({line.variantTitle}), catalog price {money(line.originalPrice, storeCurrency)}. The change applies to this order only.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <Field>
              <FieldLabel htmlFor={`line-price-${line.variantId}`}>Custom unit price in {sym}</FieldLabel>
              <Input
                id={`line-price-${line.variantId}`}
                type="number"
                min="0"
                value={overrideInput}
                onChange={(e) => setOverrideInput(e.target.value)}
                placeholder={(line.originalPrice / 100).toFixed(2)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`line-reason-${line.variantId}`}>Reason for override *</FieldLabel>
              <Input
                id={`line-reason-${line.variantId}`}
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                placeholder="e.g. VIP pricing, damaged packaging"
              />
            </Field>
          </div>
          <DialogFooter>
            {isOverridden ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => apply("", "")}>
                Reset to catalog price
              </Button>
            ) : null}
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={!overrideInput.trim() || !reasonInput.trim()} onClick={() => apply(overrideInput, reasonInput)}>
              Apply price
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
