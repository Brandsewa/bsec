import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { schema } from "@bs/db";
import { hashPassword } from "@bs/auth";
import { saasDb, type Runtime } from "../runtime.ts";
import { getAdminMe } from "../admin/me.ts";
import { assertTrialStoreLimit, checkSignupRateLimit, isDisposableEmail, verifyTurnstileToken } from "./abuse-protection.ts";
import { checkSubdomainAvailability } from "./subdomains.ts";
import { readGoogleSignupTicket } from "./google-signup.ts";
import { provisionTenant, type ProvisionTenantResult } from "./provisioning.ts";

/**
 * Account-first signup (docs/SIGNUP-FLOW-PLAN.md): the owner account is created on its own, then stores are created for the
 * signed-in owner. This replaces the single "account + store" call of the old four-step wizard.
 */

/** Thrown when someone tries to create an account for an email that already has one: the page sends them to sign in. */
export class AccountExistsError extends Error {
  readonly code = "account_exists";
  constructor() {
    super("You already have an account with this email. Sign in instead.");
  }
}

export async function ownerEmailExists(rt: Runtime, rawEmail: string): Promise<boolean> {
  const email = rawEmail.trim().toLowerCase();
  if (!email.includes("@")) return false;
  const res = await saasDb(rt).execute<{ id: string }>(sql`SELECT id FROM users WHERE LOWER(email) = ${email} LIMIT 1;`);
  return Boolean(res.rows[0]);
}

export interface CreateOwnerAccountInput {
  email: string;
  name?: string | undefined;
  password?: string | undefined;
  /** Ticket from verifyGoogleForSignup; replaces the password and fixes the email to the verified one. */
  googleTicket?: string | undefined;
  turnstileToken?: string | undefined;
  clientIp?: string | undefined;
}

/** Creates the owner's user and sign-in method. No store yet. The caller then signs the browser in with the same method. */
export async function createOwnerAccount(rt: Runtime, input: CreateOwnerAccountInput): Promise<{ userId: string; email: string }> {
  const db = saasDb(rt);
  const clientIp = input.clientIp || "127.0.0.1";
  let email = input.email.trim().toLowerCase();
  let name = input.name?.trim() ?? "";
  let googleSub: string | undefined;
  if (input.googleTicket) {
    const secret = process.env.BETTER_AUTH_SECRET?.trim();
    const ticket = secret ? readGoogleSignupTicket(secret, input.googleTicket) : null;
    if (!ticket) throw new Error("Your Google sign-in expired. Please continue with Google again.");
    email = ticket.email.toLowerCase();
    googleSub = ticket.sub;
    name = name || ticket.name;
  } else if (!input.password || input.password.length < 10) {
    throw new Error("Password must be at least 10 characters long.");
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid email address.");

  const limit = await checkSignupRateLimit(db, clientIp, email);
  if (!limit.allowed) throw new Error(`Too many attempts. Please try again in ${Math.ceil((limit.retryAfter ?? 300) / 60)} minutes.`);
  if (isDisposableEmail(email)) throw new Error("Temporary or disposable email addresses are not permitted. Please use your business or personal email.");
  // Google already vouches for a person it signed in (the ticket is a verified Google identity), so no second bot check is asked of them.
  if (!googleSub) {
    const turnstile = await verifyTurnstileToken(input.turnstileToken, clientIp);
    if (!turnstile.success) throw new Error(turnstile.reason || "Security verification failed. Please try again.");
  }

  const passwordHash = googleSub ? null : await hashPassword(input.password as string);
  return await db.transaction(async (tx) => {
    const existing = await tx.execute<{ id: string }>(sql`SELECT id FROM users WHERE LOWER(email) = ${email} LIMIT 1;`);
    if (existing.rows[0]) throw new AccountExistsError();
    const [user] = await tx
      .insert(schema.users)
      .values({ email, name: name || email.split("@")[0] || "Store Owner", emailVerified: Boolean(googleSub) })
      .returning({ id: schema.users.id });
    if (!user) throw new Error("Failed to create the account");
    await tx.insert(schema.accounts).values(
      googleSub
        ? { id: randomUUID(), userId: user.id, accountId: googleSub, providerId: "google" }
        : { id: randomUUID(), userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash },
    );
    return { userId: user.id, email };
  });
}

/** Where the store admin app lives (same rule provisioning uses for the link it returns). */
export function platformAdminUrl(): string {
  const platformDomain = process.env.PLATFORM_DOMAIN?.trim() || "bcom.si";
  const isLocal = platformDomain.includes("localhost") || platformDomain.includes("127.0.0.1");
  const adminHost = process.env.ADMIN_HOST?.trim() || (isLocal ? "localhost:5173" : `admin.${platformDomain}`);
  return `${isLocal ? "http" : "https"}://${adminHost}`;
}

export type OwnerStoreState = "active" | "trial" | "inactive";

export interface OwnerStoreRow {
  tenantId: string;
  name: string;
  slug: string;
  state: OwnerStoreState;
}

/**
 * The stores a signed-in owner holds, for the "Welcome back" screen. `inactive` means the store is suspended, waits for its
 * first payment, or its trial ended without a paid plan.
 */
export async function listOwnerStores(rt: Runtime, userId: string): Promise<{ name: string; email: string; adminUrl: string; stores: OwnerStoreRow[] }> {
  const me = await getAdminMe(rt, userId);
  const db = rt._db.db;
  const stores: OwnerStoreRow[] = [];
  for (const s of me.stores) {
    const [sub] = await db
      .select({ status: schema.subscriptions.status, end: schema.subscriptions.currentPeriodEnd })
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.tenantId, s.tenantId))
      .orderBy(desc(schema.subscriptions.createdAt))
      .limit(1);
    let state: OwnerStoreState = "active";
    if (s.status !== "active" || s.paymentRequired || sub?.status === "cancelled" || sub?.status === "past_due") state = "inactive";
    else if (sub?.status === "trialing") state = sub.end && sub.end.getTime() < Date.now() ? "inactive" : "trial";
    stores.push({ tenantId: s.tenantId, name: s.name, slug: s.slug, state });
  }
  return { name: me.user.name, email: me.user.email, adminUrl: platformAdminUrl(), stores };
}

/** A short, available placeholder address ("store-k3x9ab"): the owner picks the real one later from the setup checklist. */
async function generatePlaceholderSlug(rt: Runtime): Promise<string> {
  const db = saasDb(rt);
  for (let i = 0; i < 8; i++) {
    const slug = `store-${randomBytes(4).toString("hex").slice(0, 6)}`;
    if ((await checkSubdomainAvailability(db, slug)).available) return slug;
  }
  throw new Error("Could not find a free store address. Please try again.");
}

export interface CreateStoreForOwnerInput {
  userId: string;
  country?: string | undefined;
  storeName?: string | undefined;
  /** What they sell. At least one must be true. Omitted means both. */
  sells?: { physical: boolean; digital: boolean } | undefined;
  /** A plan chosen on the pricing page (?plan=). Unknown codes are ignored: the store starts on the default plan. */
  planCode?: string | undefined;
  /** A promo code to redeem with the store (ADR-035). A bad code stops the store from being created. */
  promoCode?: string | undefined;
  /** The signup lead saved at the email step: marked converted once the store exists (Super Admin > Signups). */
  leadId?: string | undefined;
  /** The store address the owner chose (or tried on the home page): `<slug>.bcom.si`. It must be free; without one a placeholder is used. */
  desiredSlug?: string | undefined;
  clientIp?: string | undefined;
}

/**
 * Creates a store for a signed-in owner with placeholder name and address so nobody waits on those choices. The owner is
 * active at once (not "invited"). The abuse limits that protect the old wizard still apply: signup rate and 3 stores per email.
 */
export async function createStoreForOwner(rt: Runtime, input: CreateStoreForOwnerInput): Promise<ProvisionTenantResult> {
  const db = saasDb(rt);
  const [user] = await db
    .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name, phone: schema.users.phone })
    .from(schema.users)
    .where(and(eq(schema.users.id, input.userId)))
    .limit(1);
  if (!user) throw new Error("Unauthorized: user not found");

  if (input.sells && !input.sells.physical && !input.sells.digital) throw new Error("Choose at least one: physical products or digital products.");
  const limit = await checkSignupRateLimit(db, input.clientIp || "127.0.0.1");  // per IP only: the email already spent its hourly attempts on the account step
  if (!limit.allowed) throw new Error(`Too many attempts. Please try again in ${Math.ceil((limit.retryAfter ?? 300) / 60)} minutes.`);
  await assertTrialStoreLimit(db, user.email);

  let slug: string;
  if (input.desiredSlug?.trim()) {
    const check = await checkSubdomainAvailability(db, input.desiredSlug);
    // A chosen address is never swapped for another silently: the owner picks again.
    if (!check.available) throw new Error(`The address ${input.desiredSlug.trim().toLowerCase()}.${process.env.PLATFORM_DOMAIN?.trim() || "bcom.si"} is not available. ${check.reason ?? "Please choose another."}`);
    slug = check.normalizedSlug;
  } else {
    slug = await generatePlaceholderSlug(rt);
  }
  let planCode: string | undefined;
  if (input.planCode) {
    const found = await db.execute<{ code: string }>(sql`SELECT code FROM plans WHERE code = ${input.planCode.trim().toLowerCase()} LIMIT 1;`);
    planCode = found.rows[0]?.code;
  }
  const result = await provisionTenant(rt, {
    storeName: input.storeName?.trim() || "My Store",
    slug,
    owner: { email: user.email, name: user.name, phone: user.phone ?? undefined, existingUserId: user.id },
    country: input.country,
    ...(input.sells ? { sells: input.sells } : {}),
    ...(planCode ? { planCode } : {}),
    ...(input.promoCode?.trim() ? { promoCode: input.promoCode.trim() } : {}),
    source: "self_service",
  });
  if (input.leadId) {
    try {
      await db.update(schema.signupLeads).set({ step: "store_created", updatedAt: new Date() }).where(eq(schema.signupLeads.id, input.leadId));
    } catch {
      // Non-fatal: the store exists; only the lead's status is stale.
    }
  }
  return result;
}
