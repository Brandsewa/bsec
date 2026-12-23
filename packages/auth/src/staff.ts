import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { schema, type Db } from "@bs/db";
import { CLIENT_IP_HEADER } from "./client-ip.ts";
import { suspensionGuard } from "./suspension.ts";
import { emailCodeOnlySignIn, emailCodeSessionGuard } from "./email-code.ts";
import { emailOTP, oneTap, twoFactor } from "better-auth/plugins";
import { STAFF_COOKIE_PREFIX } from "./index.ts";
import { googleAccountLinkGuard, googleSessionGuard, googleSocialProvider, type GoogleConfigLoader } from "./google.ts";

export interface StaffAuthOptions {
  baseURL?: string;
  secret?: string;
  /** Origins allowed to call the auth endpoints (the admin SPA). */
  trustedOrigins?: string[];
  /** Cookie domain shared between API and admin hosts, e.g. ".example.com". Omit on localhost. */
  cookieDomain?: string;
  /** Force the Secure cookie flag. Defaults to true when baseURL is https. */
  secureCookies?: boolean;
  /** URL of the Admin SPA, e.g. "https://admin.bcom.si" or "http://localhost:5173" */
  adminUrl?: string;
  /** Callback to send password reset email */
  onSendResetPassword?: (data: { user: { id: string; email: string; name?: string }; url: string; token: string }) => Promise<void> | void;
  /** Callback invoked after password reset completes */
  onPasswordReset?: (data: { user: { id: string; email: string; name?: string } }) => Promise<void> | void;
  /** Set to offer sign-in with an e-mailed code; the callback decides whether to send it. */
  onSendSignInCode?: (data: { email: string; code: string }) => Promise<void>;
  advanced?: BetterAuthOptions["advanced"];
  /** Platform Google client (Tier A). Omit to keep Google sign-in off. */
  loadGoogle?: GoogleConfigLoader;
}

/**
 * Staff Better Auth instance (PLAN §4, §5.3).
 * Backs global users + memberships model. Cookie prefix: `bs-staff` (STAFF_COOKIE_PREFIX).
 * Public sign-up is disabled: staff accounts are created by the create-owner operator script
 * or by accepting a staff invitation, never through an open endpoint.
 */
export function createStaffAuth(db: Db, opts: StaffAuthOptions = {}) {
  const baseURL = opts.baseURL ?? process.env.BETTER_AUTH_URL;
  const secure = opts.secureCookies ?? Boolean(baseURL?.startsWith("https://"));
  return betterAuth({
    ...(baseURL ? { baseURL } : {}),
    secret: opts.secret ?? process.env.BETTER_AUTH_SECRET,
    basePath: "/api/auth",
    ...(opts.trustedOrigins ? { trustedOrigins: opts.trustedOrigins } : {}),
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        users: schema.users,
        sessions: schema.sessions,
        accounts: schema.accounts,
        verifications: schema.verifications,
        // Store staff use their own authenticator table and flag (migration 0118). The platform's two_factors table is
        // deliberately not mapped here: the tenant runtime has no access to it. (usePlural adds the s: model "staffTwoFactor".)
        staffTwoFactors: schema.staffTwoFactors,
      },
      usePlural: true,
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 3600, // 1 hour (PLAN §4.1)
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        let adminUrl = opts.adminUrl;
        if (!adminUrl) {
          if (baseURL) {
            try {
              const u = new URL(baseURL);
              const isLocal = u.hostname === "localhost" || u.hostname === "127.0.0.1";
              adminUrl = isLocal ? "http://localhost:5173" : `${u.protocol}//admin.${u.hostname}`;
            } catch {
              adminUrl = "https://admin.bcom.si";
            }
          } else {
            adminUrl = "https://admin.bcom.si";
          }
        }
        const resetUrl = `${adminUrl}/reset-password?token=${token}`;
        if (opts.onSendResetPassword) {
          await opts.onSendResetPassword({ user, url: resetUrl, token });
        }
      },
      onPasswordReset: async ({ user }) => {
        if (opts.onPasswordReset) {
          await opts.onPasswordReset({ user });
        }
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    // Google sign-in for existing accounts only (implicit sign-up is off). Linking requires a verified local email,
    // so a pre-registered unverified account can never be taken over by a Google login.
    ...(opts.loadGoogle ? { socialProviders: { google: googleSocialProvider(opts.loadGoogle) } } : {}),
    // Google must confirm the email (Google is not a trusted-by-name provider). An unverified local account is linked only
    // after googleAccountLinkGuard removes its password login and sessions.
    account: { accountLinking: { enabled: true, requireLocalEmailVerified: false } },
    // Authenticator-app MFA is optional for store staff (plan section 9 Q1): they enrol from Account -> Security, and once
    // enrolled the sign-in asks for a code. (Platform staff use the same plugin, where it is mandatory.)
    plugins: [
      twoFactor({
        issuer: "Brand Sewa",
        schema: { user: { fields: { twoFactorEnabled: "storeTwoFactorEnabled" } }, twoFactor: { modelName: "staffTwoFactor" } },
      }), ...(opts.loadGoogle ? [oneTap({ disableSignup: true })] : []),
      // Sign-in with an e-mailed code, for existing staff only (ADR-069). Single use, stored hashed, five tries.
      ...(opts.onSendSignInCode
        ? [emailOTP({
            disableSignUp: true,
            otpLength: 6,
            expiresIn: 10 * 60,
            allowedAttempts: 5,
            storeOTP: "hashed",
            sendVerificationOTP: async ({ email, otp, type }) => {
              if (type === "sign-in") await opts.onSendSignInCode?.({ email, code: otp });
            },
          })]
        : []),
    ],
    hooks: { before: emailCodeOnlySignIn },
    databaseHooks: {
      account: { create: { before: async (account, ctx) => { await googleAccountLinkGuard(db)(account, ctx); } } },
      session: { create: { before: async (session, ctx) => { await suspensionGuard(db)(session); await emailCodeSessionGuard(db)(session, ctx); await googleSessionGuard(db, { requirePlatformStaff: false })(session, ctx); } } },
    },
    // Our own Postgres-backed limiter (checkAdminLoginLimit) guards sign-in; Better Auth's in-memory
    // limiter would not be shared across containers.
    // Our own Postgres-backed limiter (checkAdminLoginLimit) guards sign-in, and checkStaffTwoFactorRateLimit guards the
    // second-factor endpoints in the web handler. Better Auth's in-memory limiter would not be shared across containers and,
    // once enabled, also adds its own tight defaults to sign-in.
    rateLimit: { enabled: false },
    advanced: {
      cookiePrefix: STAFF_COOKIE_PREFIX,
      useSecureCookies: secure,
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      ...(opts.cookieDomain
        ? { crossSubDomainCookies: { enabled: true, domain: opts.cookieDomain } }
        : {}),
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure },
      ...opts.advanced,
    },
  });
}

export type StaffAuth = ReturnType<typeof createStaffAuth>;
