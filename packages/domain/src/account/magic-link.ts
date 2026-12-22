import { eq } from "drizzle-orm";
import { schema, type Db } from "@bs/db";

/**
 * What to do when someone asks for a staff sign-in link. The caller answers the visitor the same way in every case, so
 * this never reveals whether an address has an account.
 */
export async function staffMagicLinkDecision(db: Db, email: string): Promise<"send" | "use_password" | "ignore"> {
  const [user] = await db
    .select({ suspendedAt: schema.users.suspendedAt, authenticator: schema.users.storeTwoFactorEnabled })
    .from(schema.users)
    .where(eq(schema.users.email, email.trim().toLowerCase()))
    .limit(1);
  if (!user || user.suspendedAt) return "ignore";
  return user.authenticator ? "use_password" : "send";
}
