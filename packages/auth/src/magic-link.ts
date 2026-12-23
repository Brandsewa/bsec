import { eq } from "drizzle-orm";
import { APIError } from "better-auth/api";
import { schema, type Db } from "@bs/db";

/**
 * An e-mail link proves the mailbox, not the second factor, so an account with a store authenticator never gets a
 * session from it (ADR-069 decision 4). Links are not sent to such accounts either; this is the check that counts.
 */
export function magicLinkSessionGuard(db: Db) {
  return async (session: { userId: string }, ctx: { path?: string } | null): Promise<void> => {
    if (!ctx?.path?.startsWith("/magic-link/")) return;
    const [user] = await db.select({ store: schema.users.storeTwoFactorEnabled }).from(schema.users).where(eq(schema.users.id, session.userId)).limit(1);
    if (!user || user.store) {
      throw new APIError("FORBIDDEN", { message: "This account uses a second factor. Sign in with your password and authenticator code." });
    }
  };
}
