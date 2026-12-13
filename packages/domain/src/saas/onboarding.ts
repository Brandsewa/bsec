import { eq, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";

export interface OnboardingSteps {
  store_created: boolean;
  /** The placeholder "My Store" name was changed (account-first signup, docs/SIGNUP-FLOW-PLAN.md). */
  store_named: boolean;
  /** A business address was saved (Settings, Store details). */
  business_details: boolean;
  /** The store has a paid or manually activated plan (a trial does not count). */
  plan_active: boolean;
  product_added: boolean;
  payment_configured: boolean;
  domain_connected: boolean;
  first_order_received: boolean;
  [key: string]: boolean;
}

export interface OnboardingProgressResult {
  steps: OnboardingSteps;
  completedCount: number;
  totalCount: number;
  dismissed: boolean;
  allCompleted: boolean;
}

const DEFAULT_STEPS: OnboardingSteps = {
  store_created: true,
  store_named: false,
  business_details: false,
  plan_active: false,
  product_added: false,
  payment_configured: false,
  domain_connected: false,
  first_order_received: false,
};

/**
 * Retrieves the current onboarding setup checklist progress for the tenant (PLAN §5.2, §8).
 * Automatically updates step completion by inspecting tenant state (products, payments, domains, orders).
 */
export async function getOnboardingProgress(
  rt: Runtime,
  ctx: TenantContext,
): Promise<OnboardingProgressResult> {
  const db = rt._db.db;
  const tenantId = ctx.tenantId;

  return await withTenant(db, tenantId, async (tx) => {
    // 1. Fetch current stored progress
    const [progress] = await tx
      .select()
      .from(schema.onboardingProgress)
      .where(eq(schema.onboardingProgress.tenantId, tenantId))
      .limit(1);

    const steps: OnboardingSteps = {
      ...DEFAULT_STEPS,
      ...((progress?.steps as OnboardingSteps) ?? {}),
    };

    // 2. Dynamic state detection: check if products exist
    if (!steps.product_added) {
      const prodRes = await tx.execute<{ count: string }>(sql`
        SELECT count(*)::text as count FROM products WHERE tenant_id = ${tenantId} LIMIT 1;
      `);
      if (parseInt(prodRes.rows[0]?.count ?? "0", 10) > 0) {
        steps.product_added = true;
      }
    }

    // 2b. Name and business details come from the store settings row (the signup creates it with "My Store" and no address).
    if (!steps.store_named || !steps.business_details) {
      const settingsRow = await tx.execute<{ name: string | null; line1: string | null }>(sql`
        SELECT store_name AS name, address->>'line1' AS line1 FROM store_settings WHERE tenant_id = ${tenantId} LIMIT 1;
      `);
      const row = settingsRow.rows[0];
      if (row?.name && row.name.trim() && row.name.trim() !== "My Store") steps.store_named = true;
      if (row?.line1 && row.line1.trim()) steps.business_details = true;
    }

    // 3. Dynamic state detection: check if custom domain exists
    if (!steps.domain_connected) {
      const domainRes = await tx.execute<{ count: string }>(sql`
        SELECT count(*)::text as count FROM domains
        WHERE tenant_id = ${tenantId} AND type != 'subdomain' AND status = 'active'
        LIMIT 1;
      `);
      if (parseInt(domainRes.rows[0]?.count ?? "0", 10) > 0) {
        steps.domain_connected = true;
      }
    }

    // 4. Dynamic state detection: check if first order received
    if (!steps.first_order_received) {
      const orderRes = await tx.execute<{ count: string }>(sql`
        SELECT count(*)::text as count FROM orders WHERE tenant_id = ${tenantId} LIMIT 1;
      `);
      if (parseInt(orderRes.rows[0]?.count ?? "0", 10) > 0) {
        steps.first_order_received = true;
      }
    }

    // 5. Dynamic state detection: check if payment configured (Razorpay or COD)
    if (!steps.payment_configured) {
      const settingsRes = await tx.execute<{ checkout: { cod?: { enabled?: boolean } } }>(sql`
        SELECT checkout FROM store_settings WHERE tenant_id = ${tenantId} LIMIT 1;
      `);
      if (settingsRes.rows[0]?.checkout?.cod?.enabled) {
        steps.payment_configured = true;
      }
    }

    // Persist any updated steps
    if (progress) {
      await tx
        .update(schema.onboardingProgress)
        .set({
          steps,
          updatedAt: new Date(),
        })
        .where(eq(schema.onboardingProgress.tenantId, tenantId));
    } else {
      await tx.insert(schema.onboardingProgress).values({
        tenantId,
        steps,
      });
    }

    // 6. The plan step: done once the store is on an active plan (paid, comped or billed outside the platform).
    if (!steps.plan_active) {
      const subRes = await tx.execute<{ status: string }>(sql`
        SELECT status FROM subscriptions WHERE tenant_id = ${tenantId} ORDER BY created_at DESC LIMIT 1;
      `);
      if (subRes.rows[0]?.status === "active") steps.plan_active = true;
    }

    const stepKeys = ["store_created", "store_named", "business_details", "product_added", "payment_configured", "plan_active", "domain_connected", "first_order_received"];
    const completedCount = stepKeys.filter((k) => steps[k]).length;
    const totalCount = stepKeys.length;

    return {
      steps,
      completedCount,
      totalCount,
      dismissed: progress?.dismissed ?? false,
      allCompleted: completedCount === totalCount,
    };
  });
}

/**
 * Dismisses the onboarding checklist from the Store Admin Home screen.
 */
export async function dismissOnboardingProgress(
  rt: Runtime,
  ctx: TenantContext,
): Promise<{ success: boolean }> {
  // Hiding the setup card changes the store, so it needs the same permission as other store settings (audit A2-02).
  assertPermission(ctx, "settings.write");
  const db = rt._db.db;
  const tenantId = ctx.tenantId;

  await withTenant(db, tenantId, async (tx) => {
    await tx
      .update(schema.onboardingProgress)
      .set({ dismissed: true, updatedAt: new Date() })
      .where(eq(schema.onboardingProgress.tenantId, tenantId));
  });

  return { success: true };
}
