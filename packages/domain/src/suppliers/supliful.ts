/** Supliful public API (https://developers.supliful.com, OpenAPI at /v1/openapi.json). */
import { httpsUrl, plainText, supplierRequest } from "./http.ts";
import { SupplierError, type SupplierClient, type SupplierFetch, type SupplierOrderInput, type SupplierOrderReport, type SupplierProduct } from "./types.ts";

const BASE = "https://public-api.supliful.com/v1";

interface RawProduct {
  id: string;
  name: string;
  description?: string;
  shortDescription?: string;
  sku: string | null;
  imageUrl?: string | null;
  mockupUrls?: string[];
  available: boolean;
  status: "active" | "discontinued";
}

interface RawOrder {
  id: string;
  status: string;
  onHold: boolean;
  onHoldReasons: string[];
  lines: { id: string; productId: string; quantity: number; shipmentId: string | null }[];
  shipments: { id: string; status: "pending" | "shipped" | "returned"; trackingNumber: string | null; trackingUrl: string | null; lineIds: string[] }[];
}

function toProduct(p: RawProduct): SupplierProduct {
  const images = [p.imageUrl, ...(p.mockupUrls ?? [])].map(httpsUrl).filter((u): u is string => !!u);
  const available = p.status === "active" && p.available;
  return {
    id: p.id,
    name: p.name,
    description: plainText(p.description || p.shortDescription),
    images: [...new Set(images)],
    artworkUrl: null,
    available,
    variants: [
      {
        id: p.id,
        sku: p.sku?.trim() || `SUP-${p.id.replace(/-/g, "").slice(-10).toUpperCase()}`,
        title: "Default",
        // The API never says what Supliful charges; `retailPrice` is only a suggested consumer price.
        costMinor: null,
        costCurrency: null,
        available,
        stockQty: null,
      },
    ],
  };
}

export class SuplifulClient implements SupplierClient {
  readonly test: boolean;
  private readonly key: string;
  private readonly fetchFn: SupplierFetch;

  /** `test` marks every order as a throwaway one: never charged, never shipped. */
  constructor(key: string, test: boolean, fetchFn: SupplierFetch = fetch) {
    this.key = key;
    this.test = test;
    this.fetchFn = fetchFn;
  }

  private call<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    return supplierRequest<T>(this.fetchFn, `${BASE}${path}`, { ...init, headers: { authorization: `Bearer ${this.key}`, ...init.headers } });
  }

  async check() {
    const me = await this.call<{ connection: { name: string | null } }>("/me");
    return { account: me.connection.name ?? "Supliful" };
  }

  async listProducts(cursor?: string) {
    const query = new URLSearchParams({ limit: "100", ...(cursor ? { cursor } : {}) });
    const page = await this.call<{ data: RawProduct[]; nextCursor: string | null }>(`/products?${query}`);
    return { products: page.data.map(toProduct), nextCursor: page.nextCursor };
  }

  async getProduct(id: string) {
    try {
      return toProduct(await this.call<RawProduct>(`/products/${encodeURIComponent(id)}`));
    } catch (err) {
      if (err instanceof SupplierError && err.kind === "not_found") return null;
      throw err;
    }
  }

  buildOrder(input: SupplierOrderInput) {
    const a = input.address;
    return {
      ...(input.test ? { testMode: true } : {}),
      externalOrderId: input.reference,
      customerEmail: input.email,
      shippingAddress: {
        firstName: a.firstName,
        lastName: a.lastName,
        address1: a.line1,
        city: a.city,
        zip: a.postalCode,
        countryCode: a.country,
        ...(a.line2 ? { address2: a.line2 } : {}),
        ...(a.company ? { company: a.company } : {}),
        ...(a.phone ? { phone: a.phone } : {}),
        ...(a.state ? { stateCode: a.state.slice(0, 10) } : {}),
      },
      lines: input.lines.map((l) => ({ productId: l.externalProductId, quantity: l.quantity })),
    };
  }

  async createOrder(body: Record<string, unknown>, idempotencyKey: string) {
    try {
      const order = await this.call<{ id: string }>("/orders", { method: "POST", body, headers: { "idempotency-key": idempotencyKey } });
      return { externalId: order.id };
    } catch (err) {
      // "order-already-exists" and "idempotency-key-reused" mean we sent this before. A new key here would order twice.
      if (err instanceof SupplierError && err.status === 409) throw new SupplierError("unavailable", `${err.message}. Check your Supliful orders`);
      throw err;
    }
  }

  /** No lookup by reference; repeating the create with the same key returns the order instead. */
  async findOrder() {
    return null;
  }

  async getOrder(externalId: string): Promise<SupplierOrderReport> {
    const o = await this.call<RawOrder>(`/orders/${encodeURIComponent(externalId)}`);
    const state = o.status === "COMPLETED" ? "completed" : o.status === "CANCELED" ? "cancelled" : "open";
    return {
      state,
      status: o.status,
      holds: o.onHold ? o.onHoldReasons : [],
      shipments: o.shipments
        .filter((s) => s.status === "shipped")
        .map((s) => ({
          externalId: s.id,
          carrier: null,
          trackingNumber: s.trackingNumber,
          trackingUrl: httpsUrl(s.trackingUrl),
          lines: o.lines.filter((l) => s.lineIds.includes(l.id)).map((l) => ({ externalProductId: l.productId, quantity: l.quantity })),
        })),
    };
  }

  async cancelOrder(externalId: string) {
    await this.call(`/orders/${encodeURIComponent(externalId)}/cancel`, { method: "POST" });
  }
}
