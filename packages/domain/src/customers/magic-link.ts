/**
 * Shopper sign-in link by e-mail (ADR-069, docs/AUTH-MANAGEMENT-PLAN.md S3): for an existing customer of this store,
 * single use, 15 minutes, stored hashed. It follows the store's "email and password" sign-in switch. The answer to a
 * request is the same whether or not the address has an account.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { actionTokens, customers, withTenant, type Db } from "@bs/db";
import { isSignInMethodBlocked } from "../admin/customer-account-settings.ts";
import { createLogger } from "../logger.ts";
import { loadEmailBrand } from "../system/email-context.ts";
import { renderEmail } from "../system/email-templates.ts";
import { isPlatformEmailReady, sendPlatformEmail } from "../system/platform-mailer.ts";
import { checkRateLimit, RateLimitExceededError } from "../system/rate-limit.ts";
import { createCustomerSession } from "./session.ts";

const logger = createLogger("customer-magic-link");
const PURPOSE = "magic_link";
const TTL_MS = 15 * 60 * 1000;
const hashToken = (raw: string) => createHash("sha256").update(raw.trim()).digest("hex");

async function guard(db: Db, key: string, limit: number): Promise<void> {
  const r = await checkRateLimit(db, { key, limit, windowSeconds: 900 });
  if (!r.allowed) throw new RateLimitExceededError("Too many attempts. Please try again in a few minutes.", r.retryAfter, r.limit, key);
}

/** Whether the storefront should offer the link at all. */
export async function isCustomerMagicLinkAvailable(db: Db, tenantId: string): Promise<boolean> {
  if (await isSignInMethodBlocked(db, tenantId, "emailPasswordEnabled")) return false;
  return isPlatformEmailReady(db);
}

export async function requestCustomerMagicLink(db: Db, tenantId: string, emailInput: string, meta: { ip?: string | undefined } = {}): Promise<void> {
  const email = emailInput.trim().toLowerCase();
  await guard(db, `cust:link:ip:${tenantId}:${meta.ip ?? "127.0.0.1"}`, 5);
  await guard(db, `cust:link:email:${tenantId}:${email}`, 3);
  if (!(await isCustomerMagicLinkAvailable(db, tenantId))) throw new Error("Sign-in links are not available for this store");

  const raw = `cm_${randomBytes(32).toString("base64url")}`;
  const found = await withTenant(db, tenantId, async (tx) => {
    const [cust] = await tx
      .select({ id: customers.id, email: customers.email })
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.email, email), eq(customers.status, "active")));
    if (!cust) return null;
    await tx.insert(actionTokens).values({ tenantId, purpose: PURPOSE, targetId: cust.id, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + TTL_MS) });
    return cust;
  });
  if (!found?.email) return;

  const to = found.email;
  try {
    const brand = await loadEmailBrand(db, tenantId);
    const linkUrl = `${brand.baseUrl}/account/magic/${raw}`;
    const subject = `Your sign-in link for ${brand.storeName}`;
    const { html, text } = renderEmail("magic_link", brand, { linkUrl }, subject);
    // Not awaited: waiting only when the account exists would tell a visitor which addresses have one.
    queueMicrotask(async () => {
      try {
        await sendPlatformEmail(db, { tenantId, to, subject, html, text, fromName: brand.storeName, replyTo: brand.supportEmail ?? undefined, template: "magic_link" });
      } catch (err) {
        logger.error({ err, tenantId }, "Failed to send customer sign-in link");
      }
    });
  } catch (err) {
    logger.error({ err, tenantId }, "Failed to prepare customer sign-in link");
  }
}

export async function signInWithCustomerMagicLink(
  db: Db,
  tenantId: string,
  rawToken: string,
  meta: { ip?: string | undefined; userAgent?: string | undefined } = {},
): Promise<{ token: string }> {
  await guard(db, `cust:link:use:${tenantId}:${meta.ip ?? "127.0.0.1"}`, 10);
  if (await isSignInMethodBlocked(db, tenantId, "emailPasswordEnabled")) throw new Error("Sign-in links are not available for this store");

  return withTenant(db, tenantId, async (tx) => {
    // One guarded UPDATE, so two clicks cannot both use the link.
    const [used] = await tx
      .update(actionTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(actionTokens.tenantId, tenantId), eq(actionTokens.purpose, PURPOSE), eq(actionTokens.tokenHash, hashToken(rawToken)), isNull(actionTokens.usedAt), gt(actionTokens.expiresAt, new Date())))
      .returning({ targetId: actionTokens.targetId });
    const [cust] = used
      ? await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.tenantId, tenantId), eq(customers.id, used.targetId), eq(customers.status, "active")))
      : [];
    if (!cust) throw new Error("This sign-in link is invalid or has expired");
    // Opening the link proves the address.
    await tx.update(customers).set({ emailVerified: true, isGuest: false, updatedAt: new Date() }).where(and(eq(customers.tenantId, tenantId), eq(customers.id, cust.id)));
    const { token } = await createCustomerSession(tx, tenantId, cust.id, meta);
    return { token };
  });
}
