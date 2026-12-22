import { cashfreeRequest, paiseToRupees, toPayPalAmount } from "@bs/payments";
import type { Db } from "@bs/db";
import { loadPlatformBillingCredentials, type BillingProviderId } from "../platform/billing-settings.ts";

/**
 * Refund calls to the platform's gateways (ADR-068). Every create carries the refund's own id as the idempotency key, so a
 * retry after a lost answer can never pay the money back twice.
 */

export type GatewayRefundStatus = "pending" | "processed" | "failed";

export interface GatewayRefundRequest {
  refundId: string;
  gateway: BillingProviderId;
  paymentId: string;
  /** Cashfree only: its subscription id and the merchant-side payment id. */
  subscriptionId: string | null;
  gatewayPaymentId: string | null;
  amountMinor: number;
  currency: string;
  /** Set once the gateway has accepted the refund; a status check uses it. */
  gatewayRefundId: string | null;
}

export interface GatewayRefundAnswer {
  status: GatewayRefundStatus;
  gatewayRefundId: string | null;
  reason?: string;
}

/** The gateway definitely refused: nothing moved. Anything else thrown means the outcome is unknown. */
export class RefundRefusedError extends Error {}

export interface RefundGateway {
  create(req: GatewayRefundRequest): Promise<GatewayRefundAnswer>;
  fetch(req: GatewayRefundRequest): Promise<GatewayRefundAnswer>;
}

function mapStatus(raw: string | undefined): GatewayRefundStatus {
  const s = (raw ?? "").toUpperCase();
  if (s === "PROCESSED" || s === "SUCCESS" || s === "COMPLETED") return "processed";
  if (s === "FAILED" || s === "CANCEL" || s === "CANCELLED") return "failed";
  return "pending";
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

/** A 4xx other than "still in progress" or rate limiting means the request was rejected. */
const refused = (status: number) => status >= 400 && status < 500 && status !== 409 && status !== 429;

export function platformRefundGateway(db: Db, mode: string | null, fetchFn: typeof fetch = fetch): RefundGateway {
  async function creds(gateway: BillingProviderId) {
    const c = await loadPlatformBillingCredentials(db, gateway);
    if (!c) throw new RefundRefusedError(`No ${gateway} keys are saved`);
    if (mode && c.mode !== mode) throw new RefundRefusedError(`This was charged in ${mode} mode and ${gateway} is now in ${c.mode} mode. Switch back, or record a manual refund`);
    return c;
  }

  async function razorpay(req: GatewayRefundRequest, create: boolean): Promise<GatewayRefundAnswer> {
    const c = await creds("razorpay");
    const auth = `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString("base64")}`;
    const base = `https://api.razorpay.com/v1/payments/${encodeURIComponent(req.paymentId)}`;
    const res = create
      ? await fetchFn(`${base}/refund`, {
          method: "POST",
          headers: { Authorization: auth, "Content-Type": "application/json", "X-Refund-Idempotency": req.refundId },
          body: JSON.stringify({ amount: req.amountMinor, speed: "normal", notes: { refund_id: req.refundId } }),
          signal: AbortSignal.timeout(20_000),
        })
      : await fetchFn(`${base}/refunds/${encodeURIComponent(req.gatewayRefundId ?? "")}`, { headers: { Authorization: auth }, signal: AbortSignal.timeout(10_000) });
    const data = await json(res);
    if (!res.ok) {
      const why = String((data.error as { description?: string } | undefined)?.description ?? `HTTP ${res.status}`);
      if (create && refused(res.status)) throw new RefundRefusedError(why);
      throw new Error(why);
    }
    return { status: mapStatus(String(data.status ?? "")), gatewayRefundId: String(data.id ?? "") || req.gatewayRefundId };
  }

  async function cashfree(req: GatewayRefundRequest, create: boolean): Promise<GatewayRefundAnswer> {
    const c = await creds("cashfree");
    if (!req.subscriptionId) throw new RefundRefusedError("The Cashfree subscription of this payment is not known. Refund it in Cashfree and record a manual refund");
    const cf = { clientId: c.keyId, clientSecret: c.keySecret, mode: c.mode };
    const ref = req.refundId.replaceAll("-", "");
    const path = `/subscriptions/${encodeURIComponent(req.subscriptionId)}/refunds`;
    type Answer = { refund_status?: string; cf_refund_id?: string | number };
    const data = create
      ? await cashfreeRequest<Answer>(
          cf,
          "POST",
          path,
          {
            subscription_id: req.subscriptionId,
            payment_id: req.gatewayPaymentId ?? req.paymentId,
            ...(/^\d+$/.test(req.paymentId) ? { cf_payment_id: Number(req.paymentId) } : {}),
            refund_id: ref,
            refund_amount: paiseToRupees(req.amountMinor),
            refund_note: "Brand Sewa plan refund",
          },
          fetchFn,
          req.refundId,
        ).catch((e: unknown) => {
          const status = (e as { status?: number }).status;
          if (status && refused(status)) throw new RefundRefusedError(e instanceof Error ? e.message : "Cashfree refused the refund");
          throw e;
        })
      : await cashfreeRequest<Answer>(cf, "GET", `${path}/${ref}`, undefined, fetchFn);
    return { status: mapStatus(data.refund_status), gatewayRefundId: data.cf_refund_id ? String(data.cf_refund_id) : (req.gatewayRefundId ?? ref) };
  }

  async function paypal(req: GatewayRefundRequest, create: boolean): Promise<GatewayRefundAnswer> {
    const c = await creds("paypal");
    const host = c.mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
    const token = await json(
      await fetchFn(`${host}/v1/oauth2/token`, {
        method: "POST",
        headers: { Authorization: `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: "grant_type=client_credentials",
        signal: AbortSignal.timeout(10_000),
      }),
    );
    if (!token.access_token) throw new Error("PayPal authentication failed");
    const headers = { Authorization: `Bearer ${String(token.access_token)}`, "Content-Type": "application/json" };
    const res = create
      ? await fetchFn(`${host}/v2/payments/captures/${encodeURIComponent(req.paymentId)}/refund`, {
          method: "POST",
          headers: { ...headers, "PayPal-Request-Id": req.refundId, Prefer: "return=representation" },
          body: JSON.stringify({ amount: { currency_code: req.currency, value: toPayPalAmount(req.amountMinor, req.currency) } }),
          signal: AbortSignal.timeout(20_000),
        })
      : await fetchFn(`${host}/v2/payments/refunds/${encodeURIComponent(req.gatewayRefundId ?? "")}`, { headers, signal: AbortSignal.timeout(10_000) });
    const data = await json(res);
    if (!res.ok) {
      const why = String(data.message ?? `HTTP ${res.status}`);
      if (create && refused(res.status)) throw new RefundRefusedError(why);
      throw new Error(why);
    }
    return { status: mapStatus(String(data.status ?? "")), gatewayRefundId: String(data.id ?? "") || req.gatewayRefundId };
  }

  const call = (req: GatewayRefundRequest, create: boolean) => (req.gateway === "cashfree" ? cashfree(req, create) : req.gateway === "paypal" ? paypal(req, create) : razorpay(req, create));
  return { create: (req) => call(req, true), fetch: (req) => call(req, false) };
}

