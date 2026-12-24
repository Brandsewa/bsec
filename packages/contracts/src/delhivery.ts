import { oc } from "@orpc/contract";
import { z } from "zod";

/** Delhivery courier app, store admin side (ADR-067). API tokens are write-only, one per environment. */
const Uuid = z.string().uuid();
const Pincode = z.string().regex(/^\d{6}$/);
const Mode = z.enum(["Surface", "Express"]);
const Ok = z.object({ success: z.literal(true) });
const Environment = z.enum(["test", "live"]);
const Size = z.number().int().min(1).max(200);
const Weight = z.number().int().min(1).max(50_000);

/** A box after the first one of the same shipment (ADR-068). */
export const ParcelBox = z.object({ weightGrams: Weight, lengthCm: Size, breadthCm: Size, heightCm: Size });
export type ParcelBox = z.infer<typeof ParcelBox>;
export const MAX_PARCEL_BOXES = 5;
const ExtraBoxes = z.array(ParcelBox).max(MAX_PARCEL_BOXES - 1).optional();

export const DelhiveryOverview = z.object({
  tokenSet: z.boolean(),
  liveTokenSet: z.boolean(),
  settings: z.object({ environment: Environment, clientName: z.string(), liveClientName: z.string(), shippingMode: Mode, weightGrams: z.number(), lengthCm: z.number(), breadthCm: z.number(), heightCm: z.number() }),
  pickupPoints: z.array(z.object({ id: Uuid, locationId: Uuid, name: z.string() })),
  locations: z.array(z.object({ id: Uuid, name: z.string(), address: z.string(), city: z.string(), state: z.string(), pincode: z.string() })),
});
export type DelhiveryOverview = z.infer<typeof DelhiveryOverview>;

export const DelhiveryBooking = z.object({
  id: Uuid,
  environment: Environment,
  status: z.enum(["booking", "unknown", "booked", "failed", "cancelled"]),
  reference: z.string(),
  waybill: z.string().nullable(),
  boxCount: z.number().int(),
  parcelStatus: z.string().nullable(),
  courierStatus: z.string().nullable(),
  paymentMode: z.string(),
  codAmount: z.number(),
  pickupId: z.string().nullable(),
  lastError: z.string().nullable(),
  lastSyncedAt: z.string().nullable(),
  createdAt: z.string(),
  scans: z.array(z.object({ message: z.string(), location: z.string().nullable(), at: z.string() })),
});
export type DelhiveryBooking = z.infer<typeof DelhiveryBooking>;

export const DelhiveryOrderPanel = z.object({
  active: z.boolean(),
  connected: z.boolean(),
  environment: Environment,
  problem: z.string().nullable(),
  destinationPincode: z.string(),
  paymentMode: z.enum(["COD", "Prepaid"]).nullable(),
  codAmount: z.number(),
  pickupPoints: z.array(z.object({ id: Uuid, name: z.string() })),
  quote: z.object({ amountPaise: z.number(), pickupPointId: Uuid }).nullable(),
  defaults: z.object({ shippingMode: Mode, weightGrams: z.number(), lengthCm: z.number(), breadthCm: z.number(), heightCm: z.number(), extraBoxes: z.array(ParcelBox) }),
  items: z.array(z.object({ orderItemId: Uuid, title: z.string(), variant: z.string().nullable(), quantity: z.number().int() })),
  bookings: z.array(DelhiveryBooking),
});
export type DelhiveryOrderPanel = z.infer<typeof DelhiveryOrderPanel>;

export const DelhiveryLabel = z.object({
  environment: Environment,
  waybill: z.string(),
  /** Tracking numbers of the boxes after the first, one label each. */
  childWaybills: z.array(z.string()),
  sortCode: z.string().nullable(),
  orderNumber: z.string(),
  reference: z.string(),
  bookedAt: z.string(),
  paymentMode: z.string(),
  codAmount: z.number(),
  orderTotal: z.number(),
  shippingMode: z.string(),
  to: z.object({ name: z.string(), phone: z.string(), address: z.string(), city: z.string(), state: z.string(), pincode: z.string() }),
  seller: z.object({ name: z.string(), gstin: z.string().nullable(), logo: z.string().nullable(), address: z.string(), pincode: z.string() }),
  items: z.array(z.object({ title: z.string(), sku: z.string().nullable(), variant: z.string().nullable(), quantity: z.number().int(), unitPrice: z.number() })),
});
export type DelhiveryLabel = z.infer<typeof DelhiveryLabel>;

const ParcelRate = z.object({
  pickupPointId: Uuid,
  destinationPincode: Pincode,
  weightGrams: Weight,
  lengthCm: Size,
  breadthCm: Size,
  heightCm: Size,
  extraBoxes: ExtraBoxes,
  mode: Mode,
});

export const DelhiveryDraftOptions = z.object({
  available: z.boolean(),
  environment: Environment,
  pickupPoints: z.array(z.object({ id: Uuid, name: z.string() })),
  defaults: z.object({ shippingMode: Mode, weightGrams: z.number(), lengthCm: z.number(), breadthCm: z.number(), heightCm: z.number() }),
});
export type DelhiveryDraftOptions = z.infer<typeof DelhiveryDraftOptions>;

const BookingInput = z.object({ bookingId: Uuid });
const post = (path: string) => oc.route({ method: "POST", path: `/admin/delhivery${path}` });
const get = (path: string) => oc.route({ method: "GET", path: `/admin/delhivery${path}` });

export const delhiveryContract = {
  overview: get("").output(DelhiveryOverview),
  saveToken: post("/token").input(z.object({ token: z.string().trim().min(8).max(200), environment: Environment })).output(Ok),
  clearToken: post("/token/remove").input(z.object({ environment: Environment })).output(Ok),
  testConnection: post("/test").output(z.object({ ok: z.boolean(), message: z.string() })),
  addPickupPoint: post("/pickup-points")
    .input(z.object({ locationId: Uuid, name: z.string().trim().min(2).max(60), phone: z.string().max(20), email: z.string().email(), registeredName: z.string().trim().min(2).max(100) }))
    .output(Ok),
  linkPickupPoint: post("/pickup-points/link").input(z.object({ locationId: Uuid, name: z.string().trim().min(2).max(60) })).output(Ok),
  removePickupPoint: post("/pickup-points/remove").input(z.object({ id: Uuid })).output(Ok),
  checkPincode: get("/pincode")
    .input(z.object({ pincode: Pincode }))
    .output(z.object({ serviceable: z.boolean(), cod: z.boolean(), prepaid: z.boolean(), pickup: z.boolean(), district: z.string().nullable(), stateCode: z.string().nullable() })),
  orderPanel: get("/orders/{orderId}").input(z.object({ orderId: Uuid })).output(DelhiveryOrderPanel),
  estimate: post("/estimate").input(ParcelRate).output(z.object({ amountPaise: z.number().int(), chargeableGrams: z.number().int() })),
  draftOptions: post("/draft-options")
    .input(z.object({ items: z.array(z.object({ variantId: Uuid, quantity: z.number().int().min(1) })).max(200) }))
    .output(DelhiveryDraftOptions),
  quoteDraft: post("/quote")
    .input(ParcelRate.extend({ paymentMode: z.enum(["COD", "Prepaid"]) }))
    .output(z.object({ quoteId: Uuid, amountPaise: z.number().int(), chargeableGrams: z.number().int() })),
  book: post("/book")
    .input(
      z.object({
        orderId: Uuid,
        pickupPointId: Uuid,
        items: z.array(z.object({ orderItemId: Uuid, quantity: z.number().int().min(0).max(100_000) })).min(1).max(200),
        weightGrams: Weight,
        lengthCm: Size,
        breadthCm: Size,
        heightCm: Size,
        extraBoxes: ExtraBoxes,
        shippingMode: Mode,
        notify: z.boolean(),
      }),
    )
    .output(z.object({ bookingId: Uuid, status: z.enum(["booked", "unknown"]), waybill: z.string() })),
  checkBooking: post("/bookings/check").input(BookingInput).output(z.object({ found: z.boolean() })),
  releaseBooking: post("/bookings/release").input(BookingInput).output(Ok),
  cancel: post("/bookings/cancel").input(BookingInput).output(Ok),
  requestPickup: post("/bookings/pickup")
    .input(z.object({ bookingId: Uuid, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/) }))
    .output(z.object({ pickupId: z.string() })),
  label: get("/bookings/{bookingId}/label").input(BookingInput).output(DelhiveryLabel),
  refresh: post("/orders/refresh").input(z.object({ orderId: Uuid })).output(z.object({ checked: z.number().int(), updated: z.number().int() })),
};
