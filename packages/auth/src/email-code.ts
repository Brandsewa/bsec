import { eq } from "drizzle-orm";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { schema, type Db } from "@bs/db";

/**
 * Sign-in with an e-mailed code (ADR-069). The Better Auth plugin also ships code-based password reset, e-mail
 * verification and e-mail change endpoints; we offer none of them, so only asking for a sign-in code and using it pass.
 */
export const emailCodeOnlySignIn = createAuthMiddleware(async (ctx) => {
  const path = ctx.path ?? "";
  if (!path.includes("email-otp")) return;
  if (path === "/sign-in/email-otp") return;
  if (path === "/email-otp/send-verification-otp" && (ctx.body as { type?: unknown } | undefined)?.type === "sign-in") return;
  throw new APIError("NOT_FOUND");
});

/**
 * A code proves the mailbox, not the second factor, so an account with a store authenticator never gets a session
 * from one. No code is sent to such accounts either; this is the check that counts.
 */
export function emailCodeSessionGuard(db: Db) {
  return async (session: { userId: string }, ctx: { path?: string } | null): Promise<void> => {
    if (ctx?.path !== "/sign-in/email-otp") return;
    const [user] = await db.select({ store: schema.users.storeTwoFactorEnabled }).from(schema.users).where(eq(schema.users.id, session.userId)).limit(1);
    if (!user || user.store) {
      throw new APIError("FORBIDDEN", { message: "This account uses a second factor. Sign in with your password and authenticator code." });
    }
  };
}
