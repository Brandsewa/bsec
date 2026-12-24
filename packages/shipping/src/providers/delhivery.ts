/**
 * Delhivery B2C express API (docs/DELHIVERY-PLAN.md, ADR-067). Only the two hosts below can be called; no URL comes from
 * settings or input. "live" creates real parcels and charges the merchant's Delhivery account.
 *
 * Request and response shapes come from Delhivery's public API reference and have not been proven against their
 * servers. Parsing is therefore tolerant: a reply we cannot read is "unclear", never "success".
 */
export type DelhiveryEnvironment = "test" | "live";

export const DELHIVERY_BASE_URLS: Readonly<Record<DelhiveryEnvironment, string>> = {
  test: "https://staging-express.delhivery.com",
  live: "https://track.delhivery.com",
};

export const DELHIVERY_TRACK_BATCH = 30;

const TIMEOUT_MS = 15_000;

/**
 * `rejected` = Delhivery answered and said no (safe to try again). `unclear` = no usable answer, so a write may or may
 * not have happened and must be looked up before it is repeated.
 */
export class DelhiveryError extends Error {
  constructor(
    readonly kind: "rejected" | "unclear" | "auth",
    message: string,
  ) {
    super(message);
    this.name = "DelhiveryError";
  }
}

export type DelhiveryFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface DelhiveryPincode {
  serviceable: boolean;
  cod: boolean;
  prepaid: boolean;
  pickup: boolean;
  district: string | null;
  stateCode: string | null;
}

export interface DelhiveryWarehouse {
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pin: string;
  registeredName: string;
}

export interface DelhiveryShipmentRequest {
  waybill: string;
  reference: string;
  pickupName: string;
  consignee: { name: string; phone: string; address: string; city: string; state: string; pin: string };
  paymentMode: "COD" | "Prepaid";
  /** Rupees. */
  codAmount: number;
  totalAmount: number;
  weightGrams: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  /** Boxes after the first one. Any here makes this a multi-package shipment (MPS) with `waybill` as the master. */
  extraBoxes?: Array<{ waybill: string; weightGrams: number; lengthCm: number; breadthCm: number; heightCm: number }>;
  shippingMode: "Surface" | "Express";
  productsDescription: string;
  quantity: number;
  hsnCode: string;
  sellerName: string;
  sellerGstin: string;
  orderDate: string;
}

export interface DelhiveryBooked {
  waybill: string;
  sortCode: string | null;
}

export interface DelhiveryScan {
  status: string;
  statusType: string;
  location: string | null;
  instructions: string | null;
  at: Date;
}

export interface DelhiveryTracking {
  waybill: string;
  status: string;
  statusType: string;
  scans: DelhiveryScan[];
}

/** Characters Delhivery rejects anywhere in a manifest. */
export function cleanDelhiveryText(value: string, max = 250): string {
  return value.replace(/[&#%;\\]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const yes = (v: unknown): boolean => str(v).toUpperCase() === "Y";

/** Delhivery timestamps carry no zone; they are Indian time. */
export function parseDelhiveryTime(value: string): Date | null {
  if (!value) return null;
  const d = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(value) ? value : `${value}+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export class DelhiveryClient {
  private readonly fetchFn: DelhiveryFetch;

  constructor(
    private readonly token: string,
    private readonly environment: DelhiveryEnvironment,
    fetchFn?: DelhiveryFetch,
  ) {
    this.fetchFn = fetchFn ?? fetch;
  }

  private async call(path: string, init: { method?: "GET" | "POST"; body?: string; contentType?: string } = {}): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchFn(`${DELHIVERY_BASE_URLS[this.environment]}${path}`, {
        method: init.method ?? "GET",
        // The token goes in the header only, never in a URL that could be logged.
        headers: {
          Authorization: `Token ${this.token}`,
          Accept: "application/json",
          ...(init.contentType ? { "Content-Type": init.contentType } : {}),
        },
        ...(init.body !== undefined ? { body: init.body } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: "error",
      });
    } catch {
      throw new DelhiveryError("unclear", "Delhivery did not answer. Please try again in a minute.");
    }
    if (res.status === 401 || res.status === 403) throw new DelhiveryError("auth", "Delhivery did not accept the API token.");
    if (res.status === 429) throw new DelhiveryError("rejected", "Delhivery is busy (too many requests). Please try again in a minute.");
    if (res.status >= 500) throw new DelhiveryError("unclear", "Delhivery had a problem. Please try again in a minute.");
    const text = await res.text().catch(() => "");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      if (!res.ok) throw new DelhiveryError("rejected", `Delhivery refused the request (${res.status}).`);
      return text;
    }
    if (!res.ok) throw new DelhiveryError("rejected", `Delhivery refused the request: ${reason(json) || res.status}`);
    return json;
  }

  async checkPincode(pin: string): Promise<DelhiveryPincode> {
    const data = obj(await this.call(`/c/api/pin-codes/json/?filter_codes=${encodeURIComponent(pin)}`));
    if (!Array.isArray(data.delivery_codes)) throw new DelhiveryError("unclear", "Delhivery sent a reply we could not read.");
    const code = obj(obj(data.delivery_codes[0]).postal_code);
    const serviceable = data.delivery_codes.length > 0;
    return {
      serviceable,
      cod: serviceable && yes(code.cod),
      prepaid: serviceable && yes(code.pre_paid),
      pickup: serviceable && yes(code.pickup),
      district: str(code.district) || null,
      stateCode: str(code.state_code) || null,
    };
  }

  /** Delhivery's own estimate of what it will charge the merchant, in rupees. Approximate by their description. */
  async estimateCharge(input: { originPin: string; destinationPin: string; weightGrams: number; mode: "Surface" | "Express" }): Promise<number> {
    const q = new URLSearchParams({
      md: input.mode === "Express" ? "E" : "S",
      cgm: String(Math.round(input.weightGrams)),
      o_pin: input.originPin,
      d_pin: input.destinationPin,
      ss: "Delivered",
    });
    const data = await this.call(`/api/kinko/v1/invoice/charges/.json?${q}`);
    const row = obj(Array.isArray(data) ? data[0] : list(obj(data).data)[0]);
    const total = Number(row.total_amount);
    if (!Number.isFinite(total)) throw new DelhiveryError("unclear", "Delhivery did not return a charge for this parcel.");
    return total;
  }

  async fetchWaybill(clientName: string): Promise<string> {
    const data = await this.call(`/waybill/api/fetch/json/?cl=${encodeURIComponent(clientName)}`);
    const waybill = str(typeof data === "string" ? data.replaceAll('"', "") : obj(data).waybill);
    if (!/^[A-Za-z0-9]{6,30}$/.test(waybill)) throw new DelhiveryError("rejected", "Delhivery did not give a tracking number. Check the client name.");
    return waybill;
  }

  async createWarehouse(w: DelhiveryWarehouse): Promise<void> {
    const data = obj(
      await this.call("/api/backend/clientwarehouse/create/", {
        method: "POST",
        contentType: "application/json",
        body: JSON.stringify({
          name: w.name,
          phone: w.phone,
          email: w.email,
          address: cleanDelhiveryText(w.address),
          city: cleanDelhiveryText(w.city),
          pin: w.pin,
          country: "India",
          registered_name: cleanDelhiveryText(w.registeredName).replaceAll("_", " "),
          return_address: cleanDelhiveryText(w.address),
          return_pin: w.pin,
          return_city: cleanDelhiveryText(w.city),
          return_state: cleanDelhiveryText(w.state),
          return_country: "India",
        }),
      }),
    );
    if (data.success !== true) throw new DelhiveryError("rejected", `Delhivery did not register the pickup address: ${reason(data) || "no reason given"}`);
  }

  async createShipment(s: DelhiveryShipmentRequest): Promise<DelhiveryBooked> {
    const extras = s.extraBoxes ?? [];
    const boxes = [{ waybill: s.waybill, weightGrams: s.weightGrams, lengthCm: s.lengthCm, breadthCm: s.breadthCm, heightCm: s.heightCm }, ...extras];
    const shipment = (box: (typeof boxes)[number], index: number) => ({
      waybill: box.waybill,
      order: cleanDelhiveryText(s.reference, 50),
      name: cleanDelhiveryText(s.consignee.name, 100),
      phone: s.consignee.phone,
      add: cleanDelhiveryText(s.consignee.address),
      city: cleanDelhiveryText(s.consignee.city, 100),
      state: cleanDelhiveryText(s.consignee.state, 100),
      pin: s.consignee.pin,
      country: "India",
      payment_mode: s.paymentMode,
      // Cash is asked for on the master box only, so it can never be collected twice.
      cod_amount: index === 0 ? s.codAmount : 0,
      total_amount: s.totalAmount,
      weight: Math.round(box.weightGrams),
      shipment_length: box.lengthCm,
      shipment_width: box.breadthCm,
      shipment_height: box.heightCm,
      shipping_mode: s.shippingMode,
      products_desc: cleanDelhiveryText(s.productsDescription),
      quantity: String(s.quantity),
      hsn_code: s.hsnCode,
      seller_name: cleanDelhiveryText(s.sellerName, 100),
      seller_gst_tin: s.sellerGstin,
      order_date: s.orderDate,
      // MPS field names are not in Delhivery's public reference; confirm them on a first live multi-box booking.
      ...(extras.length > 0 ? { shipment_type: "MPS", master_id: s.waybill, mps_children: String(boxes.length), mps_amount: s.codAmount } : {}),
    });
    const payload = { shipments: boxes.map(shipment), pickup_location: { name: s.pickupName } };
    const data = obj(
      await this.call("/api/cmu/create.json", {
        method: "POST",
        contentType: "application/x-www-form-urlencoded",
        // Delhivery's own format: the JSON follows "data=" unencoded; the forbidden characters are removed above.
        body: `format=json&data=${JSON.stringify(payload)}`,
      }),
    );
    const packages = list(data.packages).map(obj);
    const pkg = packages.find((p) => str(p.waybill) === s.waybill) ?? packages[0] ?? {};
    const waybill = str(pkg.waybill);
    const saved = packages.filter((p) => str(p.status).toLowerCase() === "success" && str(p.waybill)).length;
    if (saved === boxes.length && waybill) return { waybill, sortCode: str(pkg.sort_code) || null };
    const why = packages.flatMap((p) => (Array.isArray(p.remarks) ? p.remarks : [p.remarks])).map(str).filter(Boolean).join(" ") || reason(data);
    // Seen live: a refusal that also says the package may exist. It must be looked up before anyone books again.
    // The same goes for a multi-box reply that saved only some of the boxes.
    if (saved > 0 || /partially saved|might have been/i.test(`${why} ${reason(data)}`)) {
      throw new DelhiveryError("unclear", `Delhivery refused but may have saved the parcel: ${why || reason(data)}`);
    }
    if (data.success === false || data.error === true || str(pkg.status)) {
      throw new DelhiveryError("rejected", `Delhivery did not accept the parcel: ${why || "no reason given"}`);
    }
    throw new DelhiveryError("unclear", "Delhivery sent a reply we could not read.");
  }

  async cancelShipment(waybill: string): Promise<void> {
    const data = obj(
      await this.call("/api/p/edit", { method: "POST", contentType: "application/json", body: JSON.stringify({ waybill, cancellation: "true" }) }),
    );
    if (data.status !== true && data.success !== true) {
      throw new DelhiveryError("rejected", `Delhivery did not cancel the parcel: ${reason(data) || "no reason given"}`);
    }
  }

  async track(waybills: string[]): Promise<DelhiveryTracking[]> {
    if (waybills.length === 0) return [];
    if (waybills.length > DELHIVERY_TRACK_BATCH) throw new Error(`At most ${DELHIVERY_TRACK_BATCH} tracking numbers per call`);
    const data = obj(await this.call(`/api/v1/packages/json/?waybill=${waybills.map(encodeURIComponent).join(",")}`));
    if (!Array.isArray(data.ShipmentData)) {
      // "No such number" comes back as an error text rather than an empty list.
      if (str(data.Error)) return [];
      throw new DelhiveryError("unclear", "Delhivery sent a tracking reply we could not read.");
    }
    return data.ShipmentData.flatMap((row) => {
      const shipment = obj(obj(row).Shipment);
      const waybill = str(shipment.AWB);
      if (!waybill) return [];
      const current = obj(shipment.Status);
      // Only scan fields are kept: the reply also carries the shopper's name, phone and address.
      const scans = list(shipment.Scans).flatMap((s): DelhiveryScan[] => {
        const d = obj(obj(s).ScanDetail);
        const at = parseDelhiveryTime(str(d.ScanDateTime) || str(d.StatusDateTime));
        const status = str(d.Scan);
        if (!at || !status) return [];
        return [{ status, statusType: str(d.ScanType), location: str(d.ScannedLocation) || null, instructions: str(d.Instructions) || null, at }];
      });
      return [{ waybill, status: str(current.Status), statusType: str(current.StatusType), scans }];
    });
  }

  async requestPickup(input: { warehouseName: string; date: string; time: string; packageCount: number }): Promise<string> {
    const data = obj(
      await this.call("/fm/request/new/", {
        method: "POST",
        contentType: "application/json",
        body: JSON.stringify({
          pickup_location: input.warehouseName,
          pickup_date: input.date,
          pickup_time: input.time,
          expected_package_count: input.packageCount,
        }),
      }).catch((err: unknown) => {
        throw explainPickupRefusal(err);
      }),
    );
    const id = str(data.pickup_id);
    if (!id) throw new DelhiveryError("rejected", `Delhivery did not book the pickup: ${reason(data) || "no reason given"}`);
    return id;
  }
}

/**
 * What Delhivery bills: the heavier of the scale weight and the volume weight (L x W x H in cm / 5000 = kg).
 * The divisor is the usual one for their parcels; confirm it against the merchant's rate card.
 */
export function delhiveryChargeableGrams(weightGrams: number, lengthCm: number, breadthCm: number, heightCm: number): number {
  return Math.max(Math.round(weightGrams), Math.ceil((lengthCm * breadthCm * heightCm) / 5));
}

/** Delhivery itself refuses pickups on a low wallet, even for booked parcels. Say what to do about it. */
function explainPickupRefusal(err: unknown): unknown {
  const wallet = err instanceof DelhiveryError ? /wallet balance is ([\d.]+) which is less than ([\d.]+)/i.exec(err.message) : null;
  if (!wallet) return err;
  return new DelhiveryError(
    "rejected",
    `Delhivery needs at least ₹${Math.round(Number(wallet[2]))} in your Delhivery wallet to send a pickup. It has ₹${wallet[1]}. Recharge in Delhivery One, then request the pickup again. Your booking and label stay valid.`,
  );
}

/** The human part of an error reply, trimmed; Delhivery uses several different keys. */
function reason(json: unknown): string {
  const d = obj(json);
  for (const key of ["rmk", "error", "message", "Error", "detail", "remark", "pr_exist"]) {
    const v = d[key];
    const text = Array.isArray(v) ? v.map(str).join(" ") : str(v);
    if (text && text !== "true" && text !== "false") return text.slice(0, 200);
  }
  // Field errors come as { pickup_time: ["..."], data: { message: "..." } }.
  const parts = Object.entries(d).flatMap(([k, v]) => {
    if (typeof v === "string" && v) return [`${k}: ${v}`];
    if (Array.isArray(v)) return v.map(str).filter(Boolean).map((t) => `${k}: ${t}`);
    const inner = v && typeof v === "object" ? reason(v) : "";
    return inner ? [inner] : [];
  });
  return parts.join(" ").slice(0, 200);
}

export type CourierProgress = "label_created" | "in_transit" | "out_for_delivery" | "delivered" | "rto" | "rto_delivered" | "cancelled";

/**
 * Delhivery reports a (type, status) pair. The type matters: "DL" also closes a return, so "delivered" alone never means
 * the shopper got the parcel. Anything unknown returns null and changes nothing.
 */
export function mapDelhiveryStatus(statusType: string, status: string): CourierProgress | null {
  const type = statusType.trim().toUpperCase();
  const s = status.trim().toLowerCase();
  if (type === "UD") {
    if (s === "manifested" || s === "not picked") return "label_created";
    if (s === "in transit" || s === "pending") return "in_transit";
    if (s === "dispatched") return "out_for_delivery";
    return null;
  }
  if (type === "DL") {
    if (s === "delivered") return "delivered";
    if (s === "rto") return "rto_delivered";
    return null;
  }
  if (type === "RT") return "rto";
  if (type === "CN") return "cancelled";
  return null;
}
