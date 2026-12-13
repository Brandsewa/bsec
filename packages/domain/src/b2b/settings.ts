import { must } from "./common.ts";
import { assertB2bPlan, b2bPlanIncluded } from "./entitlement.ts";
import { eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { audit, bad, BALANCE_DUE, DEFAULT_PAYMENT_TERMS, dbOf, type PaymentTerm, type Tx } from "./common.ts";

export interface B2bSettings {
  enabled: boolean;
  paymentTerms: PaymentTerm[];
  defaultTermId: string;
  allowOnline: boolean;
  allowBankTransfer: boolean;
  bankDetails: string;
  claimWindowDays: number;
  validityDays: number;
}

export async function readB2bSettings(tx: Tx, tenantId: string): Promise<B2bSettings> {
  const [row] = await tx.select().from(schema.b2bSettings).where(eq(schema.b2bSettings.tenantId, tenantId)).limit(1);
  const terms = (row?.paymentTerms as PaymentTerm[] | undefined) ?? [];
  const paymentTerms = terms.length > 0 ? terms : DEFAULT_PAYMENT_TERMS;
  return {
    enabled: row?.enabled ?? false,
    paymentTerms,
    defaultTermId: paymentTerms.find((t) => t.id === row?.defaultTermId)?.id ?? must(paymentTerms[0]).id,
    allowOnline: row?.allowOnline ?? false,
    allowBankTransfer: row?.allowBankTransfer ?? true,
    bankDetails: row?.bankDetails ?? "",
    claimWindowDays: row?.claimWindowDays ?? 7,
    validityDays: row?.validityDays ?? 7,
  };
}

export async function getB2bSettings(rt: Runtime, ctx: TenantContext): Promise<B2bSettings & { planIncluded: boolean }> {
  assertPermission(ctx, "orders.read");
  const planIncluded = await b2bPlanIncluded(dbOf(rt), ctx.tenantId);
  return { ...(await withTenant(dbOf(rt), ctx.tenantId, (tx) => readB2bSettings(tx, ctx.tenantId))), planIncluded };
}

export async function saveB2bSettings(rt: Runtime, ctx: TenantContext, input: B2bSettings): Promise<B2bSettings & { planIncluded: boolean }> {
  assertPermission(ctx, "checkout.manage");
  await assertB2bPlan(dbOf(rt), ctx.tenantId);
  if (input.paymentTerms.length === 0) throw bad("Keep at least one payment term");
  const ids = new Set<string>();
  for (const t of input.paymentTerms) {
    if (!t.id || !t.name.trim()) throw bad("Every payment term needs a name");
    if (ids.has(t.id)) throw bad("Two payment terms have the same id");
    ids.add(t.id);
    if (!Number.isInteger(t.advancePercent) || t.advancePercent < 0 || t.advancePercent > 100) throw bad("Advance must be between 0 and 100 percent");
    if (!BALANCE_DUE.includes(t.balanceDue)) throw bad("Choose when the balance is due");
    if (!Number.isInteger(t.balanceDays) || t.balanceDays < 0 || t.balanceDays > 365) throw bad("Balance days must be between 0 and 365");
  }
  if (!ids.has(input.defaultTermId)) throw bad("Choose a default payment term");
  if (!input.allowOnline && !input.allowBankTransfer) throw bad("Allow at least one way to pay");
  if (input.claimWindowDays < 0 || input.claimWindowDays > 90) throw bad("The claim window must be between 0 and 90 days");
  if (input.validityDays < 1 || input.validityDays > 180) throw bad("Sales order validity must be between 1 and 180 days");

  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const values = {
      enabled: input.enabled,
      paymentTerms: input.paymentTerms,
      defaultTermId: input.defaultTermId,
      allowOnline: input.allowOnline,
      allowBankTransfer: input.allowBankTransfer,
      bankDetails: input.bankDetails.trim().slice(0, 2000),
      claimWindowDays: input.claimWindowDays,
      validityDays: input.validityDays,
      updatedAt: new Date(),
    };
    await tx.insert(schema.b2bSettings).values({ tenantId: ctx.tenantId, ...values }).onConflictDoUpdate({ target: [schema.b2bSettings.tenantId], set: values });
    await audit(tx, ctx, "b2b.settings_updated", "store", ctx.tenantId, { enabled: input.enabled, allowOnline: input.allowOnline, allowBankTransfer: input.allowBankTransfer });
    return { ...(await readB2bSettings(tx, ctx.tenantId)), planIncluded: true };
  });
}
