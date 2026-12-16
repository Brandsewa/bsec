import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { verifyPassword } from "@bs/auth";
import { schema } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { adminBase } from "../notifications/dispatcher.ts";
import { loadPlatformBranding } from "../notifications/branding-loader.ts";
import { renderEmail } from "../system/email-templates.ts";
import { sendPlatformEmail } from "../system/platform-mailer.ts";
import { checkRateLimit } from "../system/rate-limit.ts";
import { removeAllPushSubscriptions } from "../notifications/push.ts";
import { recordSecurityEvent } from "./security.ts";

/**
 * Changing the sign-in email of a store admin (owner request 2026-12-16).
 *
 * The email is the login identity of a global user, so the change is a two-step, verified flow:
 *  1. The person asks for a new address (and re-enters their password when they have one). A 6-digit code goes to the NEW
 *     address (they control it) and another to the CURRENT address (the real owner of the login agrees), so a stolen open
 *     session cannot move the login on its own (owner decision 2026-12-16).
 *  2. They enter both codes. The email moves, the other devices are signed out and the OLD address is told.
 * The pending request lives in Better Auth's `verifications` table (one row per user), so there is no migration. The code is
 * stored hashed, expires after 15 minutes and locks after 5 wrong tries.
 */

const CODE_MINUTES = 15;
const MAX_TRIES = 5;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const identifierOf = (userId: string) => `email-change:${userId}`;
const hashCode = (userId: string, code: string) => createHash("sha256").update(`${userId}:${code}`).digest("hex");

export interface EmailChangeRequestInfo {
  ip?: string | null | undefined;
  userAgent?: string | null | undefined;
}

interface Pending {
  newEmail: string;
  /** Hash of the code sent to the new address. */
  codeHash: string;
  /** Hash of the code sent to the current address. */
  oldCodeHash: string;
  tries: number;
}

function parsePending(value: string): Pending | null {
  try {
    const v = JSON.parse(value) as Partial<Pending>;
    return typeof v.newEmail === "string" && typeof v.codeHash === "string" && typeof v.oldCodeHash === "string" && typeof v.tries === "number" ? { newEmail: v.newEmail, codeHash: v.codeHash, oldCodeHash: v.oldCodeHash, tries: v.tries } : null;
  } catch {
    return null;
  }
}

async function brand(rt: Runtime) {
  return { storeName: "Brand Sewa Admin", baseUrl: adminBase(), branding: await loadPlatformBranding(rt._db.db) };
}

/** Sends one code to the new address and one to the current address. */
export async function requestEmailChange(
  rt: Runtime,
  userId: string,
  input: { newEmail: string; currentPassword?: string | undefined },
  req?: EmailChangeRequestInfo,
): Promise<{ newEmail: string; oldEmail: string; expiresInMinutes: number }> {
  const db = rt._db.db;
  const newEmail = input.newEmail.trim().toLowerCase();
  if (!EMAIL.test(newEmail) || newEmail.length > 254) throw new Error("Enter a valid email address");

  const [user] = await db.select({ id: schema.users.id, email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (!user) throw new Error("Unauthorized: user not found");
  if (String(user.email).toLowerCase() === newEmail) throw new Error("That is already your email address");

  // Re-enter the password (people who only sign in with Google have none): a stolen open session cannot take over the login.
  const [credential] = await db
    .select({ password: schema.accounts.password })
    .from(schema.accounts)
    .where(and(eq(schema.accounts.userId, userId), eq(schema.accounts.providerId, "credential")))
    .limit(1);
  if (credential?.password) {
    if (!input.currentPassword) throw new Error("Enter your current password to change your email");
    const ok = await verifyPassword({ hash: credential.password, password: input.currentPassword });
    if (!ok) throw new Error("Your current password is not right");
  }

  const [taken] = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.email, newEmail), ne(schema.users.id, userId))).limit(1);
  if (taken) throw new Error("That email address is already used by another account");

  const limit = await checkRateLimit(db, { key: `staff:email-change:${userId}`, limit: 5, windowSeconds: 3600 });
  if (!limit.allowed) throw new Error(`Too many tries. Please wait ${Math.ceil(limit.retryAfter / 60)} minutes and try again`);

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const oldCode = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const identifier = identifierOf(userId);
  const value = JSON.stringify({ newEmail, codeHash: hashCode(userId, `new:${code}`), oldCodeHash: hashCode(userId, `old:${oldCode}`), tries: 0 } satisfies Pending);
  const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000);
  await db.transaction(async (tx) => {
    await tx.delete(schema.verifications).where(eq(schema.verifications.identifier, identifier));
    await tx.insert(schema.verifications).values({ id: crypto.randomUUID(), identifier, value, expiresAt });
  });

  const subject = "Your Brand Sewa confirmation code";
  const theBrand = await brand(rt);
  const toNew = renderEmail("staff_email_change_code", theBrand, { code, newEmail }, subject);
  const toOld = renderEmail("staff_email_change_code", theBrand, { code: oldCode, newEmail, forCurrent: true }, subject);
  const oldEmail = String(user.email);
  const sentNew = await sendPlatformEmail(db, { to: newEmail, subject, html: toNew.html, text: toNew.text, fromName: "Brand Sewa Admin", template: "staff_email_change_code" }, { ip: req?.ip ?? undefined });
  const sentOld = sentNew.status === "sent" ? await sendPlatformEmail(db, { to: oldEmail, subject, html: toOld.html, text: toOld.text, fromName: "Brand Sewa Admin", template: "staff_email_change_code" }, { ip: req?.ip ?? undefined }) : sentNew;
  if (sentNew.status !== "sent" || sentOld.status !== "sent") {
    await db.delete(schema.verifications).where(eq(schema.verifications.identifier, identifier));
    throw new Error("We could not send the codes. Check the address and try again");
  }
  return { newEmail, oldEmail, expiresInMinutes: CODE_MINUTES };
}

/** Checks the code and moves the sign-in email. `currentSessionId` stays signed in; every other device is signed out. */
export async function confirmEmailChange(
  rt: Runtime,
  userId: string,
  input: { code: string; oldCode: string },
  currentSessionId: string | undefined,
  req?: EmailChangeRequestInfo,
): Promise<{ email: string }> {
  const db = rt._db.db;
  const identifier = identifierOf(userId);
  const [row] = await db.select().from(schema.verifications).where(eq(schema.verifications.identifier, identifier)).limit(1);
  const pending = row ? parsePending(row.value) : null;
  if (!row || !pending || row.expiresAt.getTime() < Date.now()) throw new Error("This code has expired. Ask for a new one");
  if (pending.tries >= MAX_TRIES) {
    await db.delete(schema.verifications).where(eq(schema.verifications.identifier, identifier));
    throw new Error("Too many wrong codes. Ask for a new one");
  }

  const same = (a: string, b: string) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  };
  // Both checks always run, so the answer does not say which code was wrong.
  const newOk = same(hashCode(userId, `new:${input.code.trim()}`), pending.codeHash);
  const oldOk = same(hashCode(userId, `old:${input.oldCode.trim()}`), pending.oldCodeHash);
  if (!newOk || !oldOk) {
    await db.update(schema.verifications).set({ value: JSON.stringify({ ...pending, tries: pending.tries + 1 }), updatedAt: new Date() }).where(eq(schema.verifications.id, row.id));
    throw new Error("One or both codes are not right");
  }

  const [user] = await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (!user) throw new Error("Unauthorized: user not found");
  const oldEmail = String(user.email);

  try {
    await db.transaction(async (tx) => {
      await tx.update(schema.users).set({ email: pending.newEmail, emailVerified: true, updatedAt: new Date() }).where(eq(schema.users.id, userId));
      await tx.delete(schema.verifications).where(eq(schema.verifications.identifier, identifier));
    });
  } catch {
    // The address was taken between the request and now (users.email is unique).
    throw new Error("That email address is already used by another account");
  }

  // The identity changed: other devices sign in again with the new address.
  const others = currentSessionId
    ? await db.delete(schema.sessions).where(and(eq(schema.sessions.userId, userId), ne(schema.sessions.id, currentSessionId))).returning({ id: schema.sessions.id })
    : [];
  if (others.length) await removeAllPushSubscriptions(db, userId);
  await recordSecurityEvent(db, { userId, type: "email_changed", ip: req?.ip, userAgent: req?.userAgent, meta: { from: oldEmail, to: pending.newEmail, signedOut: others.length } });

  // Tell the old address, so a takeover is noticed. A failed notice must not undo a change that already happened.
  try {
    const subject = "Your Brand Sewa sign-in email was changed";
    const rendered = renderEmail("staff_email_changed", await brand(rt), { newEmail: pending.newEmail }, subject);
    await sendPlatformEmail(db, { to: oldEmail, subject, html: rendered.html, text: rendered.text, fromName: "Brand Sewa Admin", template: "staff_email_changed" });
  } catch {
    /* intentionally swallowed, see above */
  }
  return { email: pending.newEmail };
}
