/** What every supplier adapter offers (ADR-078). Adapters talk HTTP; all rules live in the services. */

export type SupplierId = "supliful" | "roastify";
export const SUPPLIER_IDS: readonly SupplierId[] = ["supliful", "roastify"];
export const SUPPLIER_NAMES: Readonly<Record<SupplierId, string>> = { supliful: "Supliful", roastify: "Roastify" };

export type SupplierFetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * "rejected" means the supplier definitely did not do what was asked; "unavailable" means we do not know whether it did,
 * so the same request may only be repeated with the same idempotency key.
 */
export type SupplierErrorKind = "auth" | "rejected" | "not_found" | "rate_limit" | "unavailable";

export class SupplierError extends Error {
  readonly kind: SupplierErrorKind;
  readonly retryAfterSeconds: number | null;
  /** The HTTP status, when the supplier answered. */
  readonly status: number | null;
  constructor(kind: SupplierErrorKind, message: string, retryAfterSeconds: number | null = null, status: number | null = null) {
    super(message);
    this.name = "SupplierError";
    this.kind = kind;
    this.retryAfterSeconds = retryAfterSeconds;
    this.status = status;
  }
}

export interface SupplierVariant {
  /** The supplier's variant id; the product id where there are no variants. */
  id: string;
  sku: string;
  title: string;
  /** What the supplier charges the merchant, in the cost currency's minor unit; null when the API does not say. */
  costMinor: number | null;
  costCurrency: string | null;
  available: boolean;
  stockQty: number | null;
}

export interface SupplierProduct {
  id: string;
  name: string;
  /** Plain text. */
  description: string;
  images: string[];
  /** Print file a supplier needs on each order line (Roastify). */
  artworkUrl: string | null;
  available: boolean;
  variants: SupplierVariant[];
}

export interface SupplierAddress {
  name: string;
  firstName: string;
  lastName: string;
  company: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  /** Two-letter or local code where known, otherwise as the shopper typed it. */
  state: string;
  postalCode: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
}

export interface SupplierOrderInput {
  /** Our reference: the same value on every retry of the same attempt. */
  reference: string;
  test: boolean;
  email: string;
  address: SupplierAddress;
  lines: { externalProductId: string; sku: string; quantity: number; artworkUrl: string | null }[];
}

export interface SupplierShipmentReport {
  externalId: string;
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  /** Which lines are in this parcel; null means everything ordered. */
  lines: { externalProductId: string; quantity: number }[] | null;
}

export interface SupplierOrderReport {
  state: "open" | "completed" | "cancelled" | "declined";
  status: string;
  holds: string[];
  shipments: SupplierShipmentReport[];
}

export interface SupplierClient {
  /** True when this key only creates test orders. */
  readonly test: boolean;
  check(): Promise<{ account: string }>;
  listProducts(cursor?: string): Promise<{ products: SupplierProduct[]; nextCursor: string | null }>;
  getProduct(id: string): Promise<SupplierProduct | null>;
  /** The exact body to send, built once and stored. */
  buildOrder(input: SupplierOrderInput): Record<string, unknown>;
  createOrder(body: Record<string, unknown>, idempotencyKey: string): Promise<{ externalId: string }>;
  /** Looks an order up by our reference; null where the supplier cannot, or has none. */
  findOrder(reference: string): Promise<{ externalId: string } | null>;
  getOrder(externalId: string): Promise<SupplierOrderReport>;
  cancelOrder(externalId: string): Promise<void>;
}
