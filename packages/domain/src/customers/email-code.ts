/**
 * Shopper sign-in with an e-mailed code (ADR-069, docs/AUTH-MANAGEMENT-PLAN.md S3): for an existing customer of this
 * store; 6 digits, 10 minutes, single use, stored hashed, only the newest code works, and few guesses per address. It
 * follows the store's "email and password" sign-in switch. A request is answered the same whether or not the address
 * has an account.
 */
import { createHash, randomInt } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { actionTokens, customers, withTenant, type Db } from "@bs/db";
import { isSignInMethodBlocked } from "../admin/customer-account-settings.ts";
import { createLogger } from "../logger.ts";
import { loadEmailBrand } from "../system/email-context.ts";
import { renderEmail } from "../system/email-templates.ts";
import { isPlatformEmailReady, sendPlatformEmail } from "../system/platform-mailer.ts";
import { checkRateLimit, RateLimitExceededError } from "../system/rate-limit.ts";
import { createCustomerSession } from "./session.ts";

const logger = createLogger("customer-email-code");
const PURPOSE = "sign_in_code";
const TTL_MS = 10 * 60 * 1000;
const WRONG = "That code is wrong or has expired";
/** Bound to the customer, so equal codes of two people never share a hash. */
const hashCode = (tenantId: string, customerId: string, code: string) => createHash("sha256").update(`${tenantId}:${customerId}:${code.trim()}`).digest("hex");

async function guard(db: Db, key: string, limit: number): Promise<void> {
  const r = await checkRateLimit(db, { key, limit, windowSeconds: 900 });
  if (!r.allowed) throw new RateLimitExceededError("Too many attempts. Please try again in a few minutes.", r.retryAfter, r.limit, key);
}

/** Whether the storefront should offer the code at all. */
export async function isCustomerEmailCodeAvailable(db: Db, tenantId: string): Promise<boolean> {
  if (await isSignInMethodBlocked(db, tenantId, "emailPasswordEnabled")) return false;
  return isPlatformEmailReady(db);
}

export async function requestCustomerSignInCode(db: Db, tenantId: string, emailInput: string, meta: { ip?: string | undefined } = {}): Promise<void> {
  const email = emailInput.trim().toLowerCase();
  await guard(db, `cust:code:ip:${tenantId}:${meta.ip ?? "127.0.0.1"}`, 10);
  await guard(db, `cust:code:email:${tenantId}:${email}`, 3);
  if (!(await isCustomerEmailCodeAvailable(db, tenantId))) throw new Error("Sign-in codes are not available for this store");

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const found = await withTenant(db, tenantId, async (tx) => {
    const [cust] = await tx
      .select({ id: customers.id, email: customers.email })
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.email, email), eq(customers.status, "active")));
    if (!cust) return null;
    // A new code replaces the old ones.
    await tx.delete(actionTokens).where(and(eq(actionTokens.tenantId, tenantId), eq(actionTokens.purpose, PURPOSE), eq(actionTokens.targetId, cust.id)));
    await tx.insert(actionTokens).values({ tenantId, purpose: PURPOSE, targetId: cust.id, tokenHash: hashCode(tenantId, cust.id, code), expiresAt: new Date(Date.now() + TTL_MS) });
    return cust;
  });
  if (!found?.email) return;

  const to = found.email;
  try {
    const brand = await loadEmailBrand(db, tenantId);
    const subject = `Your sign-in code for ${brand.storeName}`;
    const { html, text } = renderEmail("sign_in_code", brand, { code }, subject);
    // Not awaited: waiting only when the account exists would tell a visitor which addresses have one.
    queueMicrotask(async () => {
      try {
        await sendPlatformEmail(db, { tenantId, to, subject, html, text, fromName: brand.storeName, replyTo: brand.supportEmail ?? undefined, template: "sign_in_code" });
      } catch (err) {
        logger.error({ err, tenantId }, "Failed to send customer sign-in code");
      }
    });
  } catch (err) {
    logger.error({ err, tenantId }, "Failed to prepare customer sign-in code");
  }
}

export async function signInWithCustomerCode(
  db: Db,
  tenantId: string,
  input: { email: string; code: string },
  meta: { ip?: string | undefined; userAgent?: string | undefined } = {},
): Promise<{ token: string }> {
  const email = input.email.trim().toLowerCase();
  await guard(db, `cust:code:use:ip:${tenantId}:${meta.ip ?? "127.0.0.1"}`, 20);
  // Every try counts, so a six digit code cannot be guessed.
  await guard(db, `cust:code:use:email:${tenantId}:${email}`, 6);
  if (await isSignInMethodBlocked(db, tenantId, "emailPasswordEnabled")) throw new Error("Sign-in codes are not available for this store");

  return withTenant(db, tenantId, async (tx) => {
    const [cust] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.email, email), eq(customers.status, "active")));
    if (!cust) throw new Error(WRONG);
    // One guarded UPDATE, so one code cannot be used twice.
    const [used] = await tx
      .update(actionTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(actionTokens.tenantId, tenantId), eq(actionTokens.purpose, PURPOSE), eq(actionTokens.targetId, cust.id), eq(actionTokens.tokenHash, hashCode(tenantId, cust.id, input.code)), isNull(actionTokens.usedAt), gt(actionTokens.expiresAt, new Date())))
      .returning({ id: actionTokens.id });
    if (!used) throw new Error(WRONG);
    // The code proves the address.
    await tx.update(customers).set({ emailVerified: true, isGuest: false, updatedAt: new Date() }).where(and(eq(customers.tenantId, tenantId), eq(customers.id, cust.id)));
    const { token } = await createCustomerSession(tx, tenantId, cust.id, meta);
    return { token };
  });
}
