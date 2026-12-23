import { eq } from "drizzle-orm";
import { APIError } from "better-auth/api";
import { schema, type Db } from "@bs/db";

/**
 * A suspended person gets no new session by any method: password, second factor, Google or e-mail link all end in
 * session creation, so this is the one place to check (ADR-069 decision 2).
 */
export function suspensionGuard(db: Db) {
  return async (session: { userId: string }): Promise<void> => {
    const [user] = await db.select({ suspendedAt: schema.users.suspendedAt }).from(schema.users).where(eq(schema.users.id, session.userId)).limit(1);
    if (user?.suspendedAt) throw new APIError("FORBIDDEN", { message: "This account is suspended. Contact support." });
  };
}
