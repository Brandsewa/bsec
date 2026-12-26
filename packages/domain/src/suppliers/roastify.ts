/** Roastify API, beta (https://docs.roastify.app/api-reference, OpenAPI at https://api.roastify.app/openapi). */
import { httpsUrl, plainText, supplierRequest } from "./http.ts";
import { SupplierError, type SupplierClient, type SupplierFetch, type SupplierOrderInput, type SupplierOrderReport, type SupplierProduct } from "./types.ts";

const BASE = "https://api.roastify.app/v1";
const LOOKUP_PAGES = 5;

interface RawVariant {
  id: string;
  title: string;
  size: string;
  retailPrice: number;
  sku: string;
  inStock: boolean;
  stockQty: number;
}
interface RawProduct {
  id: string;
  title: string;
  description?: string;
  imageUrl?: string;
  images?: { url: string }[];
  variants?: RawVariant[];
}

/** "999" is how Roastify writes "no limit". */
const UNLIMITED = 999;

function toProduct(p: RawProduct): SupplierProduct {
  const images = [...(p.images ?? []).map((i) => i.url), p.imageUrl].map(httpsUrl).filter((u): u is string => !!u);
  const variants = (p.variants ?? []).map((v) => ({
    id: v.id,
    sku: v.sku,
    title: [v.title, v.size].filter((s, i, all) => s && all.indexOf(s) === i).join(" / ") || v.sku,
    costMinor: Number.isFinite(v.retailPrice) ? Math.round(v.retailPrice) : null,
    costCurrency: "USD",
    available: v.inStock,
    stockQty: v.stockQty >= UNLIMITED ? null : v.stockQty,
  }));
  return {
    id: p.id,
    name: p.title,
    description: plainText(p.description),
    images: [...new Set(images)],
    artworkUrl: httpsUrl(p.imageUrl),
    available: variants.some((v) => v.available),
    variants,
  };
}

export class RoastifyClient implements SupplierClient {
  readonly test: boolean;
  private readonly key: string;
  private readonly fetchFn: SupplierFetch;

  constructor(key: string, fetchFn: SupplierFetch = fetch) {
    this.key = key;
    this.test = !key.startsWith("rty_live_");
    this.fetchFn = fetchFn;
  }

  private call<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    return supplierRequest<T>(this.fetchFn, `${BASE}${path}`, { ...init, headers: { "x-api-key": this.key, ...init.headers } });
  }

  async check() {
    await this.call("/catalog/products");
    return { account: this.test ? "Test key" : "Live key" };
  }

  async listProducts(cursor?: string) {
    const query = new URLSearchParams({ pageSize: "50", ...(cursor ? { cursor } : {}) });
    const page = await this.call<{ products: RawProduct[]; pageInfo: { endCursor?: string; hasNextPage: boolean } }>(`/products?${query}`);
    return { products: page.products.map(toProduct), nextCursor: page.pageInfo.hasNextPage ? (page.pageInfo.endCursor ?? null) : null };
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
    if (!a.state) throw new SupplierError("rejected", "The order address has no state, which Roastify requires");
    const missing = input.lines.find((l) => !l.artworkUrl);
    if (missing) throw new SupplierError("rejected", `Roastify has no print artwork for ${missing.sku}`);
    return {
      externalSourceId: input.reference,
      toAddress: {
        name: a.name,
        street1: a.line1,
        city: a.city,
        state: a.state,
        country: a.country,
        zip: a.postalCode,
        email: input.email,
        ...(a.line2 ? { street2: a.line2 } : {}),
        ...(a.company ? { company: a.company } : {}),
        ...(a.phone ? { phone: a.phone } : {}),
      },
      items: input.lines.map((l) => ({ sku: l.sku, artworkUrl: l.artworkUrl, quantity: l.quantity })),
    };
  }

  async createOrder(body: Record<string, unknown>, idempotencyKey: string) {
    const made = await this.call<{ orderId: string }>("/orders", { method: "POST", body, headers: { "idempotency-key": idempotencyKey } });
    return { externalId: made.orderId };
  }

  /** The idempotency key is only kept for about a day, so look before sending again. Newest orders come first. */
  async findOrder(reference: string) {
    let cursor: string | undefined;
    for (let page = 0; page < LOOKUP_PAGES; page += 1) {
      const query = new URLSearchParams({ pageSize: "100", ...(cursor ? { cursor } : {}) });
      let found: { orders: { orderId: string; externalSourceId?: string | null }[]; pageInfo: { endCursor?: string; hasNextPage: boolean } };
      try {
        found = await this.call(`/orders?${query}`);
      } catch (err) {
        // The API answers 404 when the account has no orders at all.
        if (err instanceof SupplierError && err.kind === "not_found") return null;
        throw err;
      }
      const hit = found.orders.find((o) => o.externalSourceId === reference);
      if (hit) return { externalId: hit.orderId };
      if (!found.pageInfo.hasNextPage || !found.pageInfo.endCursor) return null;
      cursor = found.pageInfo.endCursor;
    }
    return null;
  }

  async getOrder(externalId: string): Promise<SupplierOrderReport> {
    const id = encodeURIComponent(externalId);
    const o = await this.call<{ orderStatus: string }>(`/orders/${id}`);
    const status = o.orderStatus;
    const state = status === "Canceled" ? "cancelled" : status === "Declined" ? "declined" : status === "Shipped" ? "completed" : "open";
    let shipments: SupplierOrderReport["shipments"] = [];
    if (status === "Shipped") {
      try {
        const s = await this.call<{ trackingNumber: string; trackingUrl: string; shippingCarrier: string }>(`/orders/${id}/shipping`);
        const known = (v: string | undefined) => (v && v !== "Unknown" && v !== "Not Available" ? v : null);
        shipments = [
          { externalId: `${externalId}:1`, carrier: known(s.shippingCarrier), trackingNumber: known(s.trackingNumber), trackingUrl: httpsUrl(s.trackingUrl), lines: null },
        ];
      } catch (err) {
        // No label details yet: try again at the next poll.
        if (!(err instanceof SupplierError && err.kind === "not_found")) throw err;
      }
    }
    // Shipped without tracking details yet stays open so it is asked again.
    return { state: state === "completed" && shipments.length === 0 ? "open" : state, status, holds: [], shipments };
  }

  async cancelOrder(externalId: string) {
    await this.call(`/orders/${encodeURIComponent(externalId)}/cancel`, { method: "PUT" });
  }
}
