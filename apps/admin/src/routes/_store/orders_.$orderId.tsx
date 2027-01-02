import { DelhiveryCard } from "../../components/order/delhivery-card.tsx";
import { SellerUnits } from "../../components/order/seller-units.tsx";
import { useAccess } from "../../lib/use-can.ts";
import { createFileRoute, Link, useNavigate, useRouteContext } from "@tanstack/react-router";
import { Archive, ArchiveRestore, BadgeIndianRupee, CheckCircle2, ChevronDown, Clock, Download, FileText, MoreHorizontal, PackageCheck, Trash2, Truck, Undo2, XCircle, ExternalLink, Image as ImageIcon } from "lucide-react";
import { format, formatDistanceToNowStrict } from "date-fns";
import { useIsMobile } from "../../hooks/use-mobile.ts";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, ConfirmDialog, CopyableId, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, EmptyState, PageContainer, PageHeader, PageSkeleton, TableSection, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, toast } from "@bs/ui";
import { Alert } from "@bs/ui";
import { Button } from "@bs/ui";
import { Card, CardContent, CardHeader, CardTitle } from "@bs/ui";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@bs/ui";
import { Checkbox, Field, FieldDescription, FieldLabel, RadioGroup, RadioGroupItem, SimpleSelect, Switch } from "@bs/ui";
import { Input } from "@bs/ui";
import { Skeleton } from "@bs/ui";
import { orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { downloadOrderInvoicePdf, viewOrderInvoicePdf } from "../../lib/invoice-download.ts";
import { StatusBadge, money } from "../../components/order-parts.tsx";
import { DigitalDeliveryCard } from "../../components/order/digital-delivery-card.tsx";
import { REFUND_STATUS_LABELS, RefundActions } from "../../components/refund-actions.tsx";
import { REFUND_REASON_LABELS, refundCode } from "../../lib/refund-labels.ts";
import { OrderAdjustments } from "../../components/order-costs.tsx";
import { OrderProfitCard } from "../../components/order-profit-card.tsx";

export const Route = createFileRoute("/_store/orders_/$orderId")({
  pendingComponent: () => <PageSkeleton />,
  component: OrderDetailPage,
});

const CARRIERS = ["Bluedart", "Delhivery", "DTDC", "India Post", "Xpressbees", "Ecom Express", "Shadowfax", "Own delivery"] as const;
const OTHER_CARRIER = "Other";

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 max-md:text-[12px]">
      <span className="text-muted-foreground">{label}</span>
      <span className={strong ? "text-sm font-semibold text-foreground max-md:text-[12px]" : "text-foreground"}>{value}</span>
    </div>
  );
}

const invoiceDetails = (inv: { type: string; fy: string; issuedAt: string }) => `${inv.type.replace(/_/g, " ")} · FY ${inv.fy} · ${new Date(inv.issuedAt).toLocaleDateString()}`;

const ADDRESS_ORDER = ["fullName", "name", "addressLine1", "addressLine2", "city", "state", "pincode", "country"] as const;

function AddressLines({ address }: { address: unknown }) {
  const a = (address && typeof address === "object" ? address : {}) as Record<string, unknown>;
  const text = (k: string) => (typeof a[k] === "string" && (a[k] as string).length > 0 ? (a[k] as string) : null);
  // A business order adds the company and its GSTIN; a separate delivery address adds its own contact.
  const lines = [
    { text: text("companyName") },
    ...ADDRESS_ORDER.map((k) => ({ text: text(k), copy: k === "addressLine1" })),
    { text: text("taxId") ? `GSTIN: ${text("taxId")}` : null },
    { text: text("phone") ? `Phone: ${text("phone")}` : null },
    { text: text("email") ? `Email: ${text("email")}` : null },
  ].filter((l): l is { text: string; copy?: boolean } => l.text !== null);
  if (lines.length === 0) return <p className="text-muted-foreground">No address on file.</p>;
  return (
    <address className="not-italic">
      {/* Only the street line gets a copy button (owner, 2026-12-14): it is the one pasted into courier forms. */}
      {lines.map((l, i) =>
        l.copy ? (
          <div key={i} className="flex items-center gap-1">
            <span className="min-w-0 break-words">{l.text}</span>
            <CopyableId value={l.text} label="Copy address line 1" iconOnly />
          </div>
        ) : (
          <div key={i}>{l.text}</div>
        ),
      )}
    </address>
  );
}

/** True when the billing address says something the shipping address does not (a company, a GSTIN, or another place). */
function billingDiffers(billing: unknown, shipping: unknown): boolean {
  if (!billing || typeof billing !== "object") return false;
  const b = billing as Record<string, unknown>;
  if (b["companyName"] || b["taxId"]) return true;
  const s = (shipping && typeof shipping === "object" ? shipping : {}) as Record<string, unknown>;
  return ["addressLine1", "city", "state", "pincode"].some((k) => (b[k] ?? "") !== (s[k] ?? ""));
}

function OrderDetailPage() {
  const isMobile = useIsMobile();
  const { orderId } = Route.useParams();
  const navigate = useNavigate();
  const routeContext = useRouteContext({ strict: false }) as
    | { store?: { permissions?: string[]; role?: string } }
    | undefined;
  const canDeleteOrders = (routeContext?.store?.permissions ?? []).includes("orders.delete");

  const queryClient = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [note, setNote] = useState("");
  const [fulfillOpen, setFulfillOpen] = useState(false);
  const [carrier, setCarrier] = useState<string>(CARRIERS[0]);
  const [otherCarrier, setOtherCarrier] = useState("");
  const [awb, setAwb] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  const [notify, setNotify] = useState(false);
  const [pick, setPick] = useState<Record<string, { on: boolean; qty: number }>>({});
  const { can } = useAccess();
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundRupees, setRefundRupees] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refundConfirm, setRefundConfirm] = useState(false);
  const [refundCategory, setRefundCategory] = useState<"customer_request" | "damaged_or_wrong" | "not_delivered" | "order_cancelled" | "other">("customer_request");

  const [revertTo, setRevertTo] = useState<"unfulfilled" | "in_progress" | "fulfilled" | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [paidOpen, setPaidOpen] = useState(false);
  const [paidMethod, setPaidMethod] = useState<"online" | "bank_transfer">("bank_transfer");
  const [paidReference, setPaidReference] = useState("");
  const [deleteTypedText, setDeleteTypedText] = useState("");

  const detail = useQuery(orpc.admin.orders.get.queryOptions({ input: { id: orderId } }));
  // Empty for a store that does not dropship.
  const split = useQuery(orpc.admin.marketplace.orderSplit.queryOptions({ input: { orderId } }));
  // staff without the settings permission just get the standard carrier list
  const trackingSettings = useQuery(orpc.admin.orderSettings.get.queryOptions()).data?.tracking;
  const carrierOptions = trackingSettings && trackingSettings.carriers.length > 0 ? trackingSettings.carriers.map((c) => c.name) : [...CARRIERS];
  const carrierHasLink = Boolean(trackingSettings?.carriers.find((c) => c.name === carrier && c.urlTemplate));

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: orpc.admin.marketplace.orderSplit.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.list.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.get.key({ input: { id: orderId } }) });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.profit.key({ input: { id: orderId } }) });
  };
  const onError = (e: unknown) => toast.error(errorMessage(e));

  const archive = useMutation(
    orpc.admin.orders.archive.mutationOptions({
      onSuccess: (r) => {
        const res = r.results[0];
        if (res?.ok) {
          toast.success("Order archived.");
          refresh();
        } else {
          toast.error(res?.reason ?? "Could not archive order.");
        }
      },
      onError,
    }),
  );

  const unarchive = useMutation(
    orpc.admin.orders.unarchive.mutationOptions({
      onSuccess: (r) => {
        const res = r.results[0];
        if (res?.ok) {
          toast.success("Order unarchived.");
          refresh();
        } else {
          toast.error(res?.reason ?? "Could not unarchive order.");
        }
      },
      onError,
    }),
  );

  const deleteOrder = useMutation(
    orpc.admin.orders.delete.mutationOptions({
      onSuccess: (r) => {
        const res = r.results[0];
        if (res?.ok) {
          toast.success("Order permanently deleted.");
          void queryClient.invalidateQueries({ queryKey: orpc.admin.orders.list.key() });
          void navigate({ to: "/orders" });
        } else {
          toast.error(res?.reason ?? "Could not delete order.");
        }
      },
      onError,
    }),
  );

  const confirmOrder = useMutation(
    orpc.admin.orders.confirm.mutationOptions({
      onSuccess: () => { toast.success("Order confirmed."); refresh(); },
      onError,
    }),
  );
  const advance = useMutation(
    orpc.admin.orders.advance.mutationOptions({
      onSuccess: (r) => { toast.success(r.status === "delivered" ? "Marked as delivered." : "Marked as shipped."); refresh(); },
      onError,
    }),
  );
  const ship = useMutation(
    orpc.admin.orders.ship.mutationOptions({
      onSuccess: (r) => {
        toast.success(r.fullyShipped ? "Marked as fulfilled." : "Marked as partially fulfilled.");
        setFulfillOpen(false);
        refresh();
      },
      onError,
    }),
  );
  const refundLog = useQuery(orpc.admin.refunds.list.queryOptions({ input: { orderId, pageSize: 100 } }));
  const afterRefund = () => {
    setRefundOpen(false);
    setRefundConfirm(false);
    void queryClient.invalidateQueries({ queryKey: orpc.admin.refunds.key() });
    refresh();
  };
  const refund = useMutation(
    orpc.admin.orders.refund.mutationOptions({
      onSuccess: (r) => {
        toast.success(r.status === "succeeded" ? "Refund sent." : r.status === "processing" ? "Refund is processing. Check it in the refund list." : "Refund recorded as pending. Mark it paid once you have sent the money.");
        setRefundReason("");
        afterRefund();
      },
      // A refused gateway refund is still logged, so the list is reloaded too.
      onError: (e) => { onError(e); afterRefund(); },
    }),
  );
  const invoice = useMutation(
    orpc.admin.orders.createInvoice.mutationOptions({
      onSuccess: (r) => { toast.success(`Invoice ${r.invoiceNumber} created. Download it from the Invoices card.`); refresh(); },
      onError,
    }),
  );
  const download = useMutation({
    mutationFn: (inv: { id: string; number: string }) => downloadOrderInvoicePdf(inv.id, inv.number),
    onError,
  });
  const view = useMutation({
    mutationFn: (inv: { id: string; number: string }) => viewOrderInvoicePdf(inv.id, inv.number),
    onError,
  });
  const revert = useMutation(
    orpc.admin.orders.revertStatus.mutationOptions({
      onSuccess: () => { toast.success("Order status changed back."); setRevertTo(null); refresh(); },
      onError: (e) => { setRevertTo(null); onError(e); },
    }),
  );
  const setChannel = useMutation(
    orpc.admin.orders.setChannel.mutationOptions({
      onSuccess: () => { toast.success("Sales channel updated."); refresh(); },
      onError,
    }),
  );
  const markPaid = useMutation(
    orpc.admin.orders.markPaid.mutationOptions({
      onSuccess: () => { toast.success("Payment recorded. The order is now paid."); setPaidOpen(false); refresh(); },
      onError,
    }),
  );
  const cancel = useMutation(
    orpc.admin.orders.cancel.mutationOptions({
      onSuccess: () => { toast.success("Order cancelled."); setCancelOpen(false); setCancelReason(""); refresh(); },
      onError,
    }),
  );
  const addNote = useMutation(
    orpc.admin.orders.addNote.mutationOptions({
      onSuccess: () => { setNote(""); refresh(); },
      onError,
    }),
  );
  const releasePreorder = useMutation(
    orpc.admin.preorders.releaseNow.mutationOptions({
      onSuccess: () => {
        toast.success("Pre-order released for shipping.");
        refresh();
      },
      onError,
    }),
  );

  if (detail.isLoading) {
    return (
      <PageContainer>
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-8 w-72" />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Skeleton className="h-96 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </PageContainer>
    );
  }

  if (detail.isError || !detail.data) {
    return (
      <PageContainer size="small">
        <EmptyState
          title="Could not load this order"
          description={detail.error ? errorMessage(detail.error) : "It may have been removed."}
          action={<Button onClick={() => void detail.refetch()}>Try again</Button>}
        />
      </PageContainer>
    );
  }

  const { order, items, fulfillments, invoices, events, notes, discounts, manualDiscountReason } = detail.data;
  const cancelled = order.status === "cancelled";
  const today = new Date().toISOString().slice(0, 10);
  const isPreorderHold = Boolean(order.shipsOn && order.shipsOn > today && !order.preorderReleasedAt);
  const remaining = items.filter((it) => it.quantity - it.fulfilledQty > 0);
  // Units a marketplace seller sends are not the store's to ship.
  const sellerUnits = (itemId: string) => {
    const l = split.data?.lines.find((x) => x.orderItemId === itemId);
    return l ? l.units + l.waiting + l.review + l.refunded : 0;
  };
  const sellerSending = remaining.reduce((n, it) => n + sellerUnits(it.id), 0);
  const ownUnits = (it: (typeof remaining)[number]) => Math.max(0, it.quantity - it.fulfilledQty - sellerUnits(it.id));
  const openFulfil = () => {
    setPick(Object.fromEntries(remaining.map((it) => [it.id, { on: ownUnits(it) > 0, qty: ownUnits(it) || it.quantity - it.fulfilledQty }])));
    setCarrier(carrierOptions[0] ?? CARRIERS[0]);
    setOtherCarrier("");
    setAwb("");
    setTrackingUrl("");
    setNotify(trackingSettings?.notifyByDefault ?? false);
    setFulfillOpen(true);
  };
  const chosen = remaining.filter((it) => pick[it.id]?.on && (pick[it.id]?.qty ?? 0) > 0);
  const shipsEverything = chosen.length === remaining.length && chosen.every((it) => (pick[it.id]?.qty ?? 0) === it.quantity - it.fulfilledQty);
  const carrierName = carrier === OTHER_CARRIER ? otherCarrier.trim() : carrier;
  const urlInvalid = trackingUrl.trim() !== "" && !/^https?:\/\/\S+$/i.test(trackingUrl.trim());
  const canShip = ["pending", "confirmed", "processing", "partially_fulfilled"].includes(order.status) && remaining.length > 0;
  const canDeliver = ["pending", "confirmed", "processing", "partially_fulfilled", "fulfilled"].includes(order.status);
  const canRefund = ["captured", "paid", "partially_refunded", "cod_collected"].includes(order.paymentStatus);
  const shipAddr = (order.shippingAddress && typeof order.shippingAddress === "object" ? order.shippingAddress : {}) as Record<string, unknown>;
  const customerName = [shipAddr["fullName"], shipAddr["name"]].find((v): v is string => typeof v === "string" && v.length > 0) ?? null;
  const fulfilmentBusy = advance.isPending || confirmOrder.isPending || revert.isPending;
  const taxInvoice = invoices.find((inv) => inv.type === "invoice");
  // Mirrors the server rules (ADR-054); the server decides.
  const canRevertToUnfulfilled = ["confirmed", "processing", "partially_fulfilled", "fulfilled"].includes(order.status);
  const canRevertToInProgress = ["processing", "partially_fulfilled", "fulfilled"].includes(order.status);
  const canRevertToFulfilled = order.status === "delivered" && order.paymentStatus === "paid";
  const fulfilmentLabel = ["fulfilled", "delivered"].includes(order.status)
    ? order.status === "delivered" ? "Delivered" : "Fulfilled"
    : order.status === "partially_fulfilled"
      ? "Partially fulfilled"
      : order.status === "confirmed" || order.status === "processing"
        ? "In progress"
        : "Unfulfilled";

  const customerAndShipments = (
    <>
      {/* Owner, 2026-12-14 and 2026-12-17: the channel is editable (orders moved from an old website or entered with the wrong one) and has its own card above the customer. */}
      <Card>
        <CardContent className="flex items-center justify-between gap-4 py-3 max-md:text-[12px]">
          <label htmlFor="order-channel" className="font-medium text-foreground">Sales channel</label>
          <SimpleSelect
            id="order-channel"
            className="w-40"
            value={order.channel}
            disabled={!can("orders.write") || setChannel.isPending}
            onChange={(v) => setChannel.mutate({ id: orderId, channel: v === "offline" ? "offline" : "online" })}
            options={[
              { value: "online", label: "Online" },
              { value: "offline", label: "POS / Offline" },
            ]}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Customer</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div>
            {customerName ? <p className="font-medium text-foreground">{customerName}</p> : null}
            <p className="flex items-center gap-1 text-foreground">
              <span className="min-w-0 break-all">{order.email}</span>
              {order.email ? <CopyableId value={order.email} label="Copy email" iconOnly /> : null}
            </p>
            <p className="flex items-center gap-1 text-muted-foreground">
              {order.phone}
              {order.phone ? <CopyableId value={order.phone} label="Copy phone number" iconOnly /> : null}
            </p>
          </div>
          <hr className="border-border" />
          <div>
            <p className="mb-1 text-[0.625rem] font-semibold tracking-wider text-muted-foreground uppercase">Shipping address</p>
            <AddressLines address={order.shippingAddress} />
          </div>
          <hr className="border-border" />
          <div>
            <p className="mb-1 text-[0.625rem] font-semibold tracking-wider text-muted-foreground uppercase">Billing address</p>
            {billingDiffers(order.billingAddress, order.shippingAddress) ? (
              <AddressLines address={order.billingAddress} />
            ) : (
              <p className="text-muted-foreground">Same as shipping address</p>
            )}
          </div>
        </CardContent>
      </Card>

      <DelhiveryCard orderId={orderId} canWrite={can("orders.write")} onChanged={() => void detail.refetch()} />

      {fulfillments.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2">
              Shipments
              {fulfillments.length === 1 && fulfillments[0] ? <StatusBadge status={fulfillments[0].status} /> : <Badge variant="secondary">{fulfillments.length} parcels</Badge>}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {fulfillments.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">{f.carrier ?? "Carrier pending"}</p>
                    {f.awb ? <p className="font-mono text-[13px] font-medium break-all text-foreground">{f.awb}</p> : null}
                    {f.deliveredAt ? (
                      <p className="text-xs text-muted-foreground">Delivered {new Date(f.deliveredAt).toLocaleString()}</p>
                    ) : f.shippedAt ? (
                      <p className="text-xs text-muted-foreground">Shipped {new Date(f.shippedAt).toLocaleString()}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {fulfillments.length > 1 ? <StatusBadge status={f.status} className="max-md:h-auto max-md:px-1 max-md:py-px max-md:text-[9px]" /> : null}
                    {f.trackingUrl ? (
                      <Button size="sm" nativeButton={false} render={<a href={f.trackingUrl} target="_blank" rel="noreferrer" />}>
                        Track
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </>
  );

  return (
    <PageContainer className="max-md:pt-3">
      <div className="max-md:[&_h1]:text-[16px] max-md:[&_header>div:first-child>a]:mb-3 max-md:[&_header>div:first-child>a]:text-[10px]">
      <PageHeader
        back={{ href: "/orders", label: "Orders" }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="flex items-center justify-between gap-2 max-md:w-full">
              <span className="flex items-center gap-1">
                Order ID: {order.number}
                <CopyableId value={order.number} label="Copy order ID" iconOnly />
              </span>
              {isMobile ? (
                <time dateTime={new Date(order.placedAt).toISOString()} className="text-[12px] font-normal tracking-normal text-muted-foreground">
                  {format(new Date(order.placedAt), new Date(order.placedAt).getFullYear() === new Date().getFullYear() ? "d MMM" : "d MMM yyyy")}, {formatDistanceToNowStrict(new Date(order.placedAt), { addSuffix: true })}
                </time>
              ) : null}
            </span>
            <StatusBadge status={order.paymentStatus} className="max-md:h-auto max-md:px-1 max-md:py-px max-md:text-[9px]" />
            <StatusBadge status={order.fulfillmentStatus} className="max-md:h-auto max-md:px-1 max-md:py-px max-md:text-[9px]" />
            {cancelled && order.paymentStatus !== "cancelled" && order.fulfillmentStatus !== "cancelled" ? <StatusBadge status="cancelled" className="max-md:h-auto max-md:px-1 max-md:py-px max-md:text-[9px]" /> : null}
            {order.archivedAt ? <Badge variant="secondary">Archived</Badge> : null}
          </span>
        }
        {...(isMobile ? {} : { description: `Placed on ${new Date(order.placedAt).toLocaleString()}` })}
        aside={
          <div className="flex flex-wrap items-center gap-2 max-md:w-full">
            {/* Owner, 2026-12-14: an unpaid manual order needs a way to record the money when it arrives. */}
            {order.paymentStatus === "pending" && !cancelled && order.status !== "returned" && can("orders.write") ? (
              <Button
                variant="outline"
                size="sm"
                className="bg-card max-md:min-h-9 max-md:flex-1"
                onClick={() => {
                  setPaidMethod("bank_transfer");
                  setPaidReference("");
                  setPaidOpen(true);
                }}
              >
                <BadgeIndianRupee className="mr-1.5 size-4" /> Mark as paid
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button className="max-md:min-h-9 max-md:flex-1" size="sm" disabled={!can("orders.write") || cancelled || order.status === "returned" || fulfilmentBusy} />}>
                {fulfilmentLabel}
                <ChevronDown className="ml-1.5 size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                <DropdownMenuItem disabled={!canRevertToUnfulfilled} onClick={() => setRevertTo("unfulfilled")}>
                  <Clock className="mr-2 size-4" /> Unfulfilled
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!canRevertToInProgress && (order.status !== "pending" || isPreorderHold)}
                  onClick={() => (canRevertToInProgress ? setRevertTo("in_progress") : confirmOrder.mutate({ id: orderId }))}
                >
                  <CheckCircle2 className="mr-2 size-4" /> In progress
                </DropdownMenuItem>
                {canRevertToFulfilled ? (
                  <DropdownMenuItem onClick={() => setRevertTo("fulfilled")}>
                    <Undo2 className="mr-2 size-4" /> Back to fulfilled (not delivered)
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  disabled={!canShip || isPreorderHold}
                  onClick={openFulfil}
                >
                  <Truck className="mr-2 size-4" /> {order.status === "partially_fulfilled" ? "Ship remaining items" : "Mark as fulfilled"}
                </DropdownMenuItem>
                {canDeliver ? (
                  <DropdownMenuItem onClick={() => advance.mutate({ id: orderId, to: "delivered" })}>
                    <PackageCheck className="mr-2 size-4" /> Mark delivered{order.paymentStatus === "cod_pending" ? " and cash collected" : ""}
                  </DropdownMenuItem>
                ) : null}
                {isPreorderHold ? (
                  <DropdownMenuItem onClick={() => releasePreorder.mutate({ id: order.id })}>
                    <Clock className="mr-2 size-4" /> Release pre-order now
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
            {can("orders.refund") ? (
            <Button
              variant="outline"
              size="sm"
              className="bg-card max-md:min-h-9 max-md:flex-1"
              disabled={!canRefund}
              title={canRefund ? undefined : "Nothing has been paid on this order yet."}
              onClick={() => {
                setRefundRupees(String(order.grandTotal / 100));
                setRefundOpen(true);
              }}
            >
              <Undo2 className="mr-1.5 size-4" /> Refund
            </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="icon" className="bg-card max-md:size-9" aria-label="More actions" />}>
                <MoreHorizontal className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-48">
                {taxInvoice ? (
                  <DropdownMenuItem disabled={download.isPending} onClick={() => download.mutate(taxInvoice)}>
                    <Download className="mr-2 size-4" /> Download invoice
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem disabled={invoice.isPending || !can("orders.write")} onClick={() => invoice.mutate({ id: orderId })}>
                    <FileText className="mr-2 size-4" /> Create invoice
                  </DropdownMenuItem>
                )}
                {order.archivedAt ? (
                  <DropdownMenuItem disabled={unarchive.isPending || !can("orders.write")} onClick={() => unarchive.mutate({ ids: [orderId] })}>
                    <ArchiveRestore className="mr-2 size-4" /> Unarchive order
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem disabled={archive.isPending || !can("orders.write")} onClick={() => archive.mutate({ ids: [orderId] })}>
                    <Archive className="mr-2 size-4" /> Archive order
                  </DropdownMenuItem>
                )}
                {can("orders.cancel") ? (
                  <DropdownMenuItem variant="destructive" disabled={cancelled} onClick={() => setCancelOpen(true)}>
                    <XCircle className="mr-2 size-4" /> Cancel order
                  </DropdownMenuItem>
                ) : null}
                {Boolean(order.archivedAt) && canDeleteOrders ? (
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={deleteOrder.isPending}
                    onClick={() => {
                      setDeleteTypedText("");
                      setDeleteOpen(true);
                    }}
                  >
                    <Trash2 className="mr-2 size-4" /> Delete order
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid gap-4">
          <SellerUnits orderId={orderId} split={split.data?.lines ?? []} items={items} canSend={can("orders.write")} />
          {order.shipsOn ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning-soft p-4 text-warning">
              <div className="flex items-center gap-3">
                <Clock className="h-5 w-5 shrink-0 text-warning" />
                <div>
                  <p className="text-sm font-semibold">
                    Pre-order · Ships on {new Date(order.shipsOn).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                  </p>
                  <p className="text-xs text-warning">
                    {order.preorderReleasedAt
                      ? `Released early for fulfillment on ${new Date(order.preorderReleasedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
                      : isPreorderHold
                        ? "Held for fulfillment until the ship date or until released early."
                        : "Ship date reached. Ready for fulfillment."}
                  </p>
                </div>
              </div>
              {isPreorderHold && (
                <Button
                  size="sm"
                  variant="outline"
                  className="border-warning/30 bg-background/50 hover:bg-warning-soft"
                  disabled={releasePreorder.isPending}
                  onClick={() => releasePreorder.mutate({ id: order.id })}
                >
                  {releasePreorder.isPending ? "Releasing..." : "Release now"}
                </Button>
              )}
            </div>
          ) : null}

          <TableSection title="Items" note={`${items.length} ${items.length === 1 ? "product" : "products"}`} boxClassName="max-md:overflow-visible max-md:rounded-none max-md:border-0 max-md:bg-transparent">
              <Table aria-label="Items" className="max-md:text-[12px]">
                <TableHeader className="[&_tr]:border-0">
                  <TableRow>
                    <TableHead className="hidden w-8 sm:table-cell">#</TableHead>
                    <TableHead className="max-sm:rounded-l-md">Item</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Rate</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Qty</TableHead>
                    <TableHead className="rounded-r-md text-right">Price</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((it, index) => (
                    <TableRow key={it.id}>
                      <TableCell className="hidden px-3 text-muted-foreground tabular-nums sm:table-cell">{index + 1}</TableCell>
                      <TableCell className="w-full px-3 whitespace-normal">
                        <div className="flex items-center gap-3">
                          <div className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-muted">
                            {it.imageUrl ? <img src={it.imageUrl} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" aria-hidden />}
                          </div>
                          <div className="grid min-w-0 gap-0.5">
                            <p className="font-medium text-foreground">{it.productTitle}</p>
                            {/* On a phone the Rate and Qty columns are folded in here, so the line total stays on screen. */}
                            <p className="text-muted-foreground tabular-nums sm:hidden">{it.quantity} × {money(it.unitPrice, order.currency ?? "INR")}</p>
                            <p className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
                              <span>{[it.variantTitle, it.sku].filter(Boolean).join(" · ") || "Default"}</span>
                              {it.shipsOn ? <span className="rounded bg-warning-soft px-1.5 text-[10px] font-medium text-warning">Pre-order</span> : null}
                              {it.fulfilledQty > 0 ? <span>{it.fulfilledQty} of {it.quantity} fulfilled</span> : null}
                              {it.returnedQty > 0 ? <span>{it.returnedQty} returned</span> : null}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden px-3 text-right tabular-nums sm:table-cell">{money(it.unitPrice, order.currency ?? "INR")}</TableCell>
                      <TableCell className="hidden px-3 text-right tabular-nums sm:table-cell">{it.quantity}</TableCell>
                      <TableCell className="px-3 text-right font-medium tabular-nums">{money(it.total, order.currency ?? "INR")}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
          </TableSection>

          <DigitalDeliveryCard orderId={orderId} canWrite={can("orders.write")} />

          {refundLog.data?.items.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Refunds</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                {refundLog.data.items.map((r) => (
                  <div key={r.id} className="grid gap-1.5 text-sm">
                    <Row label={REFUND_STATUS_LABELS[r.status] ?? r.status} value={money(r.amount, r.currency)} />
                    <p className="text-muted-foreground text-xs break-all">
                      {new Date(r.createdAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                      {r.reference ? ` · Ref ${r.reference}` : ""}
                      {r.failureReason ? ` · ${r.failureReason}` : ""}
                    </p>
                    <Link to="/refunds/$refundId" params={{ refundId: r.id }} className="text-xs underline underline-offset-2">View {refundCode(r.id)}</Link>
                    <RefundActions refund={{ ...r, canApprove: refundLog.data?.canApprove ?? false }} />
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>Summary</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2">
              <Row label="Subtotal" value={money(order.subtotal, order.currency ?? "INR")} />
              {order.discountTotal > 0 ? <Row label={`Discount${discounts.some((d) => d.amount > 0) ? ` (${discounts.filter((d) => d.amount > 0).map((d) => d.code ?? d.title).join(", ")})` : manualDiscountReason ? ` (${manualDiscountReason})` : ""}`} value={`−${money(order.discountTotal, order.currency ?? "INR")}`} /> : null}
              <Row label="Shipping" value={money(order.shippingTotal - order.extraCharges.reduce((n, c) => n + c.amount, 0), order.currency ?? "INR")} />
              {order.extraCharges.map((c, i) => <Row key={`${c.label}-${i}`} label={c.label} value={money(c.amount, order.currency ?? "INR")} />)}
              {order.codFee > 0 ? <Row label="COD fee" value={money(order.codFee, order.currency ?? "INR")} /> : null}
              <Row label="Tax" value={money(order.taxTotal, order.currency ?? "INR")} />
              <div className="border-t border-border pt-2">
                <Row label="Total" value={money(order.grandTotal, order.currency ?? "INR")} strong />
              </div>
              {order.baseGrandTotal != null && order.baseCurrency && (order.currency ?? "INR") !== order.baseCurrency ? (
                <div className="text-right text-xs text-muted-foreground">Base total: ~{money(order.baseGrandTotal, order.baseCurrency)}</div>
              ) : null}
            </CardContent>
          </Card>

          {/* Phones (owner, 2026-12-12): who and where comes straight after the totals. */}
          {isMobile ? customerAndShipments : null}

          {invoices.length > 0 ? (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <CardTitle>Invoices</CardTitle>
                {invoices.length === 1 ? invoices.map((inv) => <span key={inv.id} className="text-muted-foreground">FY {inv.fy}</span>) : null}
              </CardHeader>
              <CardContent className="grid gap-2">
                {invoices.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{inv.number}</span>
                      {inv.duplicateOf ? <Badge variant="secondary">Duplicate of {inv.duplicateOf}</Badge> : null}
                      {/* With several documents each row says which one it is. */}
                      {invoices.length > 1 ? <span className="text-muted-foreground">{invoiceDetails(inv)}</span> : null}
                    </span>
                    <span className="flex items-center gap-2 max-md:w-full">
                      <Button className="max-md:min-h-9 max-md:flex-1" variant="outline" size="sm" aria-label={`Open link to ${inv.number} in a new tab`} disabled={view.isPending} onClick={() => view.mutate(inv)}>
                        <ExternalLink className="mr-1.5 size-4" /> Open link
                      </Button>
                      <Button className="max-md:min-h-9 max-md:flex-1" variant="outline" size="sm" aria-label={`Download ${inv.number} as PDF`} disabled={download.isPending} onClick={() => download.mutate(inv)}>
                        <Download className="mr-1.5 size-4" /> Download
                      </Button>
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {can("finance.read") ? <OrderAdjustments orderId={orderId} canEdit={can("finance.write") && can("orders.write")} /> : null}

          <Card>
            <CardHeader>
              <CardTitle>Timeline</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (note.trim()) addNote.mutate({ id: orderId, body: note.trim() });
                }}
              >
                <Input aria-label="Add a note" placeholder="Add a note (visible to staff only)" value={note} onChange={(e) => setNote(e.target.value)} />
                <Button type="submit" variant="outline" size="sm" disabled={!note.trim() || addNote.isPending}>
                  Add note
                </Button>
              </form>
              {notes.map((n) => (
                <div key={n.id} className="rounded-md border border-border bg-muted p-3">
                  <p className="text-foreground">{n.body}</p>
                  <p className="text-muted-foreground">{new Date(n.createdAt).toLocaleString()} · note</p>
                </div>
              ))}
              <div className="ml-2 grid gap-4 border-l-2 border-border pl-4">
                {events.length > 0 ? (
                  events.map((ev) => (
                    <div key={ev.id}>
                      <p className="font-medium text-foreground">{ev.message}</p>
                      <p className="text-muted-foreground">
                        {new Date(ev.createdAt).toLocaleString()} · {ev.actorName ?? ev.actorType}
                      </p>
                    </div>
                  ))
                ) : (
                  <div>
                    <p className="font-medium text-foreground">Order placed</p>
                    <p className="text-muted-foreground">{new Date(order.placedAt).toLocaleString()}</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4">
          {isMobile ? null : customerAndShipments}
          {can("finance.read") ? <OrderProfitCard orderId={orderId} /> : null}
        </div>
      </div>

      <Dialog open={fulfillOpen} onOpenChange={setFulfillOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Fulfill items</DialogTitle>
            <DialogDescription>Choose what is in this parcel. Anything left out can be shipped later with its own tracking number.</DialogDescription>
          </DialogHeader>
          {sellerSending > 0 ? (
            <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm text-foreground">
              {sellerSending} {sellerSending === 1 ? "unit is" : "units are"} with your marketplace seller or left out as refunded, so {sellerSending === 1 ? "it is" : "they are"} not ticked here. Only add {sellerSending === 1 ? "it" : "them"} if you are sending {sellerSending === 1 ? "it" : "them"} yourself.
            </p>
          ) : null}
          <div className="grid gap-2">
            {remaining.map((it) => {
              const left = it.quantity - it.fulfilledQty;
              const row = pick[it.id] ?? { on: false, qty: left };
              return (
                <div key={it.id} className="flex items-center gap-3 rounded-md bg-muted px-3 py-2">
                  <Checkbox
                    aria-label={`Include ${it.productTitle}`}
                    checked={row.on}
                    onCheckedChange={(v) => setPick((p) => ({ ...p, [it.id]: { on: v === true, qty: row.qty } }))}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">{it.productTitle}</p>
                    <p className="truncate text-xs text-muted-foreground">{[it.variantTitle, it.sku].filter(Boolean).join(" · ") || "Default"}</p>
                  </div>
                  <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Input
                      aria-label={`Quantity of ${it.productTitle}`}
                      className="h-8 w-16 text-center"
                      inputMode="numeric"
                      disabled={!row.on}
                      value={String(row.qty)}
                      onChange={(e) => {
                        const n = Math.min(left, Math.max(0, Math.floor(Number(e.target.value.replace(/\D/g, "")) || 0)));
                        setPick((p) => ({ ...p, [it.id]: { on: row.on, qty: n } }));
                      }}
                    />
                    of {left}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="fulfil-awb">Tracking number</FieldLabel>
              <Input id="fulfil-awb" value={awb} onChange={(e) => setAwb(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="fulfil-carrier">Shipping carrier</FieldLabel>
              <SimpleSelect id="fulfil-carrier" value={carrier} onChange={setCarrier} options={[...carrierOptions, OTHER_CARRIER].map((c) => ({ value: c, label: c }))} />
            </Field>
          </div>
          {carrier === OTHER_CARRIER ? (
            <Field>
              <FieldLabel htmlFor="fulfil-other">Carrier name</FieldLabel>
              <Input id="fulfil-other" value={otherCarrier} onChange={(e) => setOtherCarrier(e.target.value)} />
            </Field>
          ) : null}
          <Field>
            <FieldLabel htmlFor="fulfil-url">Tracking URL</FieldLabel>
            <Input id="fulfil-url" inputMode="url" placeholder={carrierHasLink ? "Created from the tracking number" : "https://"} value={trackingUrl} onChange={(e) => setTrackingUrl(e.target.value)} aria-invalid={urlInvalid} />
            {urlInvalid ? <p className="text-xs text-destructive">Enter a full link starting with http:// or https://</p> : null}
          </Field>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Switch checked={notify} onCheckedChange={setNotify} aria-label="Notify customer" />
            Notify customer
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFulfillOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={ship.isPending || chosen.length === 0 || urlInvalid || (carrier === OTHER_CARRIER && !carrierName)}
              onClick={() =>
                ship.mutate({
                  id: orderId,
                  items: chosen.map((it) => ({ orderItemId: it.id, quantity: pick[it.id]?.qty ?? 0 })),
                  ...(carrierName ? { carrier: carrierName } : {}),
                  ...(awb.trim() ? { awb: awb.trim() } : {}),
                  ...(trackingUrl.trim() ? { trackingUrl: trackingUrl.trim() } : {}),
                  notify,
                })
              }
            >
              {ship.isPending ? "Saving..." : shipsEverything ? "Mark as fulfilled" : "Mark as partially fulfilled"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={refundOpen} onOpenChange={(open) => { setRefundOpen(open); setRefundConfirm(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{refundConfirm ? `Confirm refund of ${money(Math.round(Number(refundRupees) * 100), order.currency ?? "INR")}` : `Refund ${order.number}`}</DialogTitle>
            <DialogDescription>
              {refundConfirm
                ? "An online payment is sent back through the payment gateway straight away and cannot be undone. Cash on delivery and other offline payments are recorded as pending: send the money yourself, then mark it as paid."
                : `Order total ${money(order.grandTotal, order.currency ?? "INR")}. Enter the amount to refund in the order currency.`}
            </DialogDescription>
          </DialogHeader>
          {refundConfirm ? (
            <div className="grid gap-1 text-sm">
              <Row label="Order" value={order.number} />
              <Row label="Customer" value={customerName ?? order.email ?? "Unknown"} />
              <Row label="Reason" value={REFUND_REASON_LABELS[refundCategory] ?? refundCategory} />
              <Row label="Details" value={refundReason.trim() || "Not given"} />
            </div>
          ) : (
            <>
              <Field>
                <FieldLabel htmlFor="refund-amount">Amount ({order.currency ?? "INR"})</FieldLabel>
                <Input id="refund-amount" inputMode="decimal" value={refundRupees} onChange={(e) => setRefundRupees(e.target.value)} />
              </Field>
              <Field>
                <FieldLabel>Reason</FieldLabel>
                <SimpleSelect
                  ariaLabel="Refund reason"
                  value={refundCategory}
                  onChange={(v) => setRefundCategory(v as typeof refundCategory)}
                  options={["customer_request", "damaged_or_wrong", "not_delivered", "order_cancelled", "other"].map((value) => ({ value, label: REFUND_REASON_LABELS[value] ?? value }))}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="refund-reason">Details</FieldLabel>
                <Input id="refund-reason" value={refundReason} onChange={(e) => setRefundReason(e.target.value)} placeholder="Optional" />
              </Field>
            </>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => (refundConfirm ? setRefundConfirm(false) : setRefundOpen(false))}>
              {refundConfirm ? "Go back" : "Cancel"}
            </Button>
            <Button
              disabled={refund.isPending || !(Number(refundRupees) > 0)}
              onClick={() => (refundConfirm ? refund.mutate({ id: orderId, amount: Math.round(Number(refundRupees) * 100), reasonCategory: refundCategory, ...(refundReason.trim() ? { reason: refundReason.trim() } : {}) }) : setRefundConfirm(true))}
            >
              {refund.isPending ? "Refunding..." : refundConfirm ? "Confirm refund" : "Review refund"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={paidOpen} onOpenChange={setPaidOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark {order.number} as paid</DialogTitle>
            <DialogDescription>Record that {money(order.grandTotal, order.currency ?? "INR")} has been received. The order is confirmed and counted in your sales.</DialogDescription>
          </DialogHeader>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium text-foreground">How was it paid?</legend>
            <RadioGroup value={paidMethod} onValueChange={(v) => setPaidMethod(v === "online" ? "online" : "bank_transfer")} className="gap-2">
              <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border p-3 hover:bg-muted/50">
                <RadioGroupItem value="online" />
                <span className="text-foreground">Online (UPI, card, payment link)</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border p-3 hover:bg-muted/50">
                <RadioGroupItem value="bank_transfer" />
                <span className="text-foreground">Bank transfer (NEFT, IMPS, RTGS)</span>
              </label>
            </RadioGroup>
          </fieldset>
          <Field>
            <FieldLabel htmlFor="paid-reference">Transaction ID (optional)</FieldLabel>
            <Input id="paid-reference" autoComplete="off" maxLength={120} value={paidReference} onChange={(e) => setPaidReference(e.target.value)} />
            <FieldDescription>UTR, UPI reference or receipt number, so you can match it later.</FieldDescription>
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPaidOpen(false)}>
              Not yet
            </Button>
            <Button
              disabled={markPaid.isPending}
              onClick={() => markPaid.mutate({ id: orderId, method: paidMethod, ...(paidReference.trim() ? { reference: paidReference.trim() } : {}) })}
            >
              {markPaid.isPending ? "Saving..." : "Mark as paid"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel {order.number}?</DialogTitle>
            <DialogDescription>This stops fulfillment and releases reserved stock. It cannot be undone.</DialogDescription>
          </DialogHeader>
          {cancel.isError ? <Alert variant="destructive">{errorMessage(cancel.error)}</Alert> : null}
          <Field>
            <FieldLabel htmlFor="cancel-reason">Reason</FieldLabel>
            <Input id="cancel-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Cancelled by store staff" />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelOpen(false)}>
              Keep order
            </Button>
            <Button
              variant="destructive"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate({ id: orderId, reason: cancelReason.trim() || "Cancelled by store staff" })}
            >
              {cancel.isPending ? "Cancelling..." : "Cancel order"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={revertTo !== null}
        onOpenChange={(open) => { if (!open) setRevertTo(null); }}
        title="Change the order status back?"
        description={
          revertTo === "fulfilled"
            ? "The order goes back to Fulfilled and the delivery date is cleared."
            : `The order goes back to ${revertTo === "unfulfilled" ? "Unfulfilled" : "In progress"}. Any shipment on it is cancelled. The customer may already have received a shipping message.`
        }
        confirmLabel="Change status"
        pending={revert.isPending}
        onConfirm={() => { if (revertTo) revert.mutate({ id: orderId, to: revertTo }); }}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete order ${order.number}?`}
        description={`This permanently deletes ${order.number}${invoices.length ? `, including ${invoices.map((i) => i.number).join(", ")}` : ""}, with its payments, refunds, returns and shipments, and takes its sale out of your books. Costs you added stay in Expenses. It cannot be undone. Type "${order.number}" to confirm.`}
        confirmLabel="Delete order"
        confirmDisabled={deleteTypedText.trim() !== order.number}
        pending={deleteOrder.isPending}
        destructive
        onConfirm={() => deleteOrder.mutate({ ids: [orderId] })}
      >
        <div className="pt-2">
          <Input
            aria-label="Confirm deletion"
            placeholder={order.number}
            value={deleteTypedText}
            onChange={(e) => setDeleteTypedText(e.target.value)}
          />
        </div>
      </ConfirmDialog>
    </PageContainer>
  );
}
