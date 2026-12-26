import { createHmac, randomInt } from "node:crypto";
import { placeholderEmailForPhone } from "./placeholder-email.ts";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { type Db, customerOtps, customers, tenants, withTenant } from "@bs/db";
import { cleanPhoneValue, phoneVariants } from "../markets/addresses.ts";
import { createCustomerSession } from "./session.ts";
import { isSignInMethodBlocked } from "../admin/customer-account-settings.ts";

export interface RequestOtpResult {
  success: boolean;
  expiresAt: Date;
  devOtp?: string | undefined;
}

export interface CustomerRecord {
  id: string;
  phone: string | null;
  email: string;
  name: string;
  phoneVerified: boolean;
  emailVerified: boolean;
}

export interface VerifyOtpResult {
  success: boolean;
  customer: CustomerRecord;
  token: string;
}

/**
 * Keyed hash (HMAC-SHA256 with the server secret) rather than a plain hash: a 6-digit code has only 900,000 values, so a
 * plain hash of it can be reversed in a moment by anyone who can read the table (audit A2-06). The key never leaves the server.
 */
function hashOtp(otp: string): string {
  const key = process.env.BETTER_AUTH_SECRET || "bsec-development-only-otp-key";
  return createHmac("sha256", key).update(otp.trim()).digest("hex");
}

export async function requestCustomerOtp(
  db: Db,
  tenantId: string,
  phone: string,
): Promise<RequestOtpResult> {
  if (await isSignInMethodBlocked(db, tenantId, "phoneOtpEnabled")) {
    throw new Error("Phone OTP sign-in is disabled for this store");
  }

  const cleanPhone = cleanPhoneValue(phone);
  // Generate 6 digit OTP
  const rawOtp = String(randomInt(100000, 999999));
  const otpHash = hashOtp(rawOtp);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  await withTenant(db, tenantId, async (tx) => {
    await tx.insert(customerOtps).values({
      tenantId,
      phone: cleanPhone,
      otpHash,
      attempts: 0,
      expiresAt,
    });
  });

  return {
    success: true,
    expiresAt,
    devOtp: rawOtp,
  };
}

export async function verifyCustomerOtp(
  db: Db,
  tenantId: string,
  phone: string,
  otp: string,
  meta: { ip?: string | undefined; userAgent?: string | undefined } = {},
): Promise<VerifyOtpResult> {
  if (await isSignInMethodBlocked(db, tenantId, "phoneOtpEnabled")) {
    throw new Error("Phone OTP sign-in is disabled for this store");
  }

  const cleanPhone = cleanPhoneValue(phone);
  const providedHash = hashOtp(otp);

  const outcome = await withTenant(db, tenantId, async (tx): Promise<VerifyOtpResult | { failed: true }> => {
    const [record] = await tx
      .select()
      .from(customerOtps)
      .where(
        and(
          eq(customerOtps.tenantId, tenantId),
          eq(customerOtps.phone, cleanPhone),
          isNull(customerOtps.consumedAt),
          gt(customerOtps.expiresAt, new Date()),
        ),
      )
      .orderBy(sql`${customerOtps.createdAt} DESC`)
      .limit(1);

    if (!record || record.attempts >= 5) {
      return { failed: true };
    }

    if (record.otpHash !== providedHash) {
      // Must commit: throwing inside withTenant would roll the increment back and disable the limit.
      await tx
        .update(customerOtps)
        .set({ attempts: sql`${customerOtps.attempts} + 1` })
        .where(eq(customerOtps.id, record.id));
      return { failed: true };
    }

    // Mark consumed
    await tx
      .update(customerOtps)
      .set({ consumedAt: new Date() })
      .where(eq(customerOtps.id, record.id));

    // An account saved before country codes holds the same number in another form: sign that one in, not a new one.
    const [store] = await tx.select({ country: tenants.country }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    const [blocked] = await tx
      .select({ id: customers.id, status: customers.status, phone: customers.phone })
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), inArray(customers.phone, phoneVariants(cleanPhone, store?.country ?? "IN"))))
      .limit(1);
    const accountPhone = blocked?.phone ?? cleanPhone;
    // A blocked customer cannot sign in; the failure looks exactly like a wrong code.
    if (blocked && blocked.status !== "active") {
      return { failed: true };
    }

    // Upsert customer
    const [cust] = await tx
      .insert(customers)
      .values({
        tenantId,
        phone: accountPhone,
        email: placeholderEmailForPhone(accountPhone),
        name: "",
        phoneVerified: true,
        isGuest: false,
      })
      .onConflictDoUpdate({
        target: [customers.tenantId, customers.phone],
        set: { phoneVerified: true, isGuest: false, updatedAt: new Date() },
      })
      .returning();

    if (!cust) {
      throw new Error("Failed to upsert customer");
    }

    const customerRecord: CustomerRecord = {
      id: cust.id,
      phone: cust.phone,
      email: cust.email,
      name: cust.name,
      phoneVerified: cust.phoneVerified,
      emailVerified: cust.emailVerified,
    };

    // The token is an opaque session secret (only its hash is stored); it goes into an httpOnly cookie.
    const { token } = await createCustomerSession(tx, tenantId, cust.id, meta);

    return {
      success: true,
      customer: customerRecord,
      token,
    };
  });

  if ("failed" in outcome) {
    throw new Error("Invalid or expired OTP");
  }
  return outcome;
}
