import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed links for abandoned cart recovery (ADR-074). The address holds a cart id and an expiry, never an email, name or
 * the cart's own token, and the signature binds the store and the purpose, so a link cannot be edited, used on another
 * store, or turned from one kind into the other. Nothing is stored.
 */

export type RecoveryLinkPurpose = "restore" | "unsubscribe";

const TTL_DAYS: Record<RecoveryLinkPurpose, number> = { restore: 30, unsubscribe: 365 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function key(): string {
  const k = process.env.TENANT_SECRETS_KEY ?? process.env.ENCRYPTION_KEY;
  if (!k && process.env.NODE_ENV === "production") throw new Error("TENANT_SECRETS_KEY is required to create recovery links");
  return k ?? "dev-only-cart-recovery-key";
}

function mac(tenantId: string, purpose: RecoveryLinkPurpose, cartId: string, exp: string): string {
  return createHmac("sha256", key()).update(`cart-${purpose}:${tenantId}:${cartId}:${exp}`).digest("base64url");
}

export function signRecoveryToken(tenantId: string, purpose: RecoveryLinkPurpose, cartId: string, now = Date.now()): string {
  const exp = (now + TTL_DAYS[purpose] * 86_400_000).toString(36);
  return `${cartId}.${exp}.${mac(tenantId, purpose, cartId, exp)}`;
}

/** The cart id behind a link, or null when it is forged, expired, made for another store or another purpose. */
export function verifyRecoveryToken(tenantId: string, purpose: RecoveryLinkPurpose, token: string, now = Date.now()): string | null {
  const [cartId, exp, sig, extra] = token.split(".");
  if (!cartId || !exp || !sig || extra !== undefined || !UUID.test(cartId)) return null;
  const expected = Buffer.from(mac(tenantId, purpose, cartId, exp));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const expiresAt = parseInt(exp, 36);
  return Number.isFinite(expiresAt) && expiresAt > now ? cartId : null;
}

export function recoveryLinks(baseUrl: string, tenantId: string, cartId: string, discountCode?: string | null) {
  const restore = signRecoveryToken(tenantId, "restore", cartId);
  const unsubscribe = signRecoveryToken(tenantId, "unsubscribe", cartId);
  const code = discountCode ? `?code=${encodeURIComponent(discountCode)}` : "";
  return {
    recoveryUrl: `${baseUrl}/api/storefront/cart/recover/${restore}${code}`,
    unsubscribeUrl: `${baseUrl}/cart-reminders/${unsubscribe}`,
    /** Accepts the one-click POST a mail app sends (RFC 8058). */
    oneClickUrl: `${baseUrl}/api/storefront/cart/reminders/${unsubscribe}`,
  };
}

/** Suppressions keep only this, so an opt-out survives without holding the address. */
export function recoveryEmailHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}
