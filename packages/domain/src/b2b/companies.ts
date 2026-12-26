import { must } from "./common.ts";
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { escapeLikePattern } from "../media-services.ts";
import { validateGstin } from "../orders/gst-validation.ts";
import { phoneValueProblem } from "@bs/contracts/phone";
import { assignId, ensureIds } from "./ids.ts";
import { buildOrderView } from "./views.ts";
import { assertB2bPlan, b2bPlanIncluded } from "./entitlement.ts";
import { audit, bad, dbOf, emailBuyer, notFound, type Tx } from "./common.ts";
import { readB2bSettings } from "./settings.ts";

export interface B2bAddress {
  companyName?: string | undefined;
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string | undefined;
  city: string;
  state: string;
  pincode: string;
  country?: string | undefined;
}

export interface SaveCompanyInput {
  id?: string | undefined;
  name: string;
  gstin?: string | null | undefined;
  status: "active" | "inactive";
  priceListId: string | null;
  termId: string | null;
  /** Paise; null = no limit. */
  creditLimit?: number | null | undefined;
  holdWhenOverdue?: boolean | undefined;
  shippingAddress: B2bAddress | null;
  billingAddress: B2bAddress | null;
  note?: string | null | undefined;
}

export async function listCompanies(rt: Runtime, ctx: TenantContext, input: { q?: string | undefined; page?: number | undefined } = {}) {
  assertPermission(ctx, "customers.read");
  const page = Math.max(1, input.page ?? 1);
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    await ensureIds(tx, ctx.tenantId, "company");
    const like = input.q?.trim() ? `%${escapeLikePattern(input.q.trim())}%` : null;
    const where = and(eq(schema.b2bCompanies.tenantId, ctx.tenantId), like ? or(ilike(schema.b2bCompanies.name, like), ilike(schema.b2bCompanies.gstin, like), ilike(schema.b2bCompanies.code, like)) : undefined);
    const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.b2bCompanies).where(where);
    const rows = await tx.select().from(schema.b2bCompanies).where(where).orderBy(asc(schema.b2bCompanies.name), asc(schema.b2bCompanies.id)).limit(50).offset((page - 1) * 50);
    const lists = await tx.select({ id: schema.priceLists.id, name: schema.priceLists.name }).from(schema.priceLists).where(eq(schema.priceLists.tenantId, ctx.tenantId));
    const ids = rows.map((r) => r.id);
    const contacts = ids.length ? await tx.select({ id: schema.b2bContacts.companyId, n: sql<number>`count(*)::int` }).from(schema.b2bContacts).where(and(eq(schema.b2bContacts.tenantId, ctx.tenantId), inArray(schema.b2bContacts.companyId, ids))).groupBy(schema.b2bContacts.companyId) : [];
    return {
      items: rows.map((r) => ({
        id: r.id,
        code: r.code ?? "",
        name: r.name,
        gstin: r.gstin,
        status: r.status as "active" | "inactive",
        priceListName: lists.find((l) => l.id === r.priceListId)?.name ?? null,
        contacts: Number(contacts.find((c) => c.id === r.id)?.n ?? 0),
      })),
      total: Number(count?.n ?? 0),
      page,
    };
  });
}

async function companyRow(tx: Tx, tenantId: string, id: string) {
  const [row] = await tx.select().from(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, tenantId), eq(schema.b2bCompanies.id, id))).limit(1);
  if (!row) throw notFound("Company");
  return row;
}

export async function getCompany(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "customers.read");
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    await ensureIds(tx, ctx.tenantId, "company");
    const row = await companyRow(tx, ctx.tenantId, input.id);
    const [list] = row.priceListId ? await tx.select({ name: schema.priceLists.name }).from(schema.priceLists).where(and(eq(schema.priceLists.tenantId, ctx.tenantId), eq(schema.priceLists.id, row.priceListId))).limit(1) : [];
    const contacts = await tx
      .select({ id: schema.b2bContacts.id, customerId: schema.customers.id, name: schema.customers.name, email: schema.customers.email, phone: schema.customers.phone, verified: sql<boolean>`${schema.customers.emailVerified} or ${schema.customers.phoneVerified}` })
      .from(schema.b2bContacts)
      .innerJoin(schema.customers, and(eq(schema.customers.tenantId, schema.b2bContacts.tenantId), eq(schema.customers.id, schema.b2bContacts.customerId)))
      .where(and(eq(schema.b2bContacts.tenantId, ctx.tenantId), eq(schema.b2bContacts.companyId, input.id)))
      .orderBy(asc(schema.b2bContacts.createdAt));
    const orders = await tx
      .select()
      .from(schema.b2bOrders)
      .where(and(eq(schema.b2bOrders.tenantId, ctx.tenantId), eq(schema.b2bOrders.companyId, input.id), ne(schema.b2bOrders.status, "draft"), isNull(schema.b2bOrders.archivedAt)))
      .orderBy(desc(schema.b2bOrders.createdAt))
      .limit(20);
    // What the company still owes on placed orders: total less accepted claims and verified payments.
    const owed = await tx.execute<{ owed: string }>(sql`
      select coalesce(sum(greatest(0, o.grand_total
        - coalesce((select sum(c.accepted_amount) from b2b_claims c where c.tenant_id = o.tenant_id and c.b2b_order_id = o.id), 0)
        - coalesce((select sum(case when p.method = 'refund' then -p.amount else p.amount end) from b2b_payments p where p.tenant_id = o.tenant_id and p.b2b_order_id = o.id and p.status = 'verified'), 0))), 0) as owed
      from b2b_orders o join orders r on r.tenant_id = o.tenant_id and r.id = o.order_id
      where o.tenant_id = ${ctx.tenantId} and o.company_id = ${input.id} and o.status = 'placed' and r.status <> 'cancelled'`);
    const recent = [];
    for (const o of orders) {
      const v = await buildOrderView(tx, ctx.tenantId, o);
      recent.push({ id: v.id, number: v.number, stage: v.stage, grandTotal: v.grandTotal, owed: v.stage === "po_submitted" ? null : v.money.owed, createdAt: v.createdAt });
    }
    return {
      id: row.id,
      code: row.code ?? "",
      priceListName: list?.name ?? null,
      name: row.name,
      gstin: row.gstin,
      status: row.status as "active" | "inactive",
      priceListId: row.priceListId,
      termId: row.termId,
      creditLimit: row.creditLimit,
      holdWhenOverdue: row.holdWhenOverdue,
      shippingAddress: row.shippingAddress as B2bAddress | null,
      billingAddress: row.billingAddress as B2bAddress | null,
      note: row.note,
      outstanding: Number(owed.rows[0]?.owed ?? 0),
      // A buyer sees nothing of B2B while the store has it switched off or its plan does not include it (findBuyer).
      access: { enabled: (await readB2bSettings(tx, ctx.tenantId)).enabled, planIncluded: await b2bPlanIncluded(tx, ctx.tenantId) },
      contacts: contacts.map((c) => ({ ...c, email: String(c.email), verified: Boolean(c.verified) })),
      orders: recent,
    };
  });
}

export async function saveCompany(rt: Runtime, ctx: TenantContext, input: SaveCompanyInput): Promise<{ id: string }> {
  assertPermission(ctx, "customers.write");
  await assertB2bPlan(dbOf(rt), ctx.tenantId);
  const name = input.name.trim();
  if (!name) throw bad("Enter the company name");
  const gstin = input.gstin?.trim().toUpperCase() || null;
  if (gstin) {
    const check = validateGstin(gstin);
    if (!check.valid) throw bad(check.error ?? "That GSTIN is not valid");
  }
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    if (input.priceListId) {
      const [list] = await tx.select({ id: schema.priceLists.id }).from(schema.priceLists).where(and(eq(schema.priceLists.tenantId, ctx.tenantId), eq(schema.priceLists.id, input.priceListId))).limit(1);
      if (!list) throw notFound("Price list");
    }
    if (input.termId) {
      const settings = await readB2bSettings(tx, ctx.tenantId);
      if (!settings.paymentTerms.some((t) => t.id === input.termId)) throw bad("That payment term no longer exists");
    }
    const values = {
      name,
      gstin,
      status: input.status,
      priceListId: input.priceListId,
      termId: input.termId,
      // Left as they are when a caller does not send them.
      ...(input.creditLimit === undefined ? {} : { creditLimit: input.creditLimit }),
      ...(input.holdWhenOverdue === undefined ? {} : { holdWhenOverdue: input.holdWhenOverdue }),
      shippingAddress: input.shippingAddress,
      billingAddress: input.billingAddress,
      note: input.note?.trim() || null,
      updatedAt: new Date(),
    };
    let id = input.id;
    let existingRow: typeof schema.b2bCompanies.$inferSelect | null = null;
    if (id) {
      existingRow = await companyRow(tx, ctx.tenantId, id);
    }
    const [tenantRow] = await tx.select({ country: schema.tenants.country }).from(schema.tenants).where(eq(schema.tenants.id, ctx.tenantId)).limit(1);
    const defaultCountry = tenantRow?.country ?? "IN";
    for (const [nextAddr, prevAddr] of [
      [input.shippingAddress, existingRow?.shippingAddress as B2bAddress | null | undefined],
      [input.billingAddress, existingRow?.billingAddress as B2bAddress | null | undefined],
    ] as const) {
      if (nextAddr?.phone?.trim() && nextAddr.phone !== prevAddr?.phone) {
        const problem = phoneValueProblem(nextAddr.phone, (nextAddr as { country?: string }).country ?? defaultCountry);
        if (problem) throw bad(problem);
      }
    }
    if (id) {
      await tx.update(schema.b2bCompanies).set(values).where(and(eq(schema.b2bCompanies.tenantId, ctx.tenantId), eq(schema.b2bCompanies.id, id)));
    } else {
      const [created] = await tx.insert(schema.b2bCompanies).values({ tenantId: ctx.tenantId, ...values }).returning({ id: schema.b2bCompanies.id });
      id = must(created).id;
      await assignId(tx, ctx.tenantId, "company", id);
    }
    await audit(tx, ctx, input.id ? "b2b.company_updated" : "b2b.company_created", "b2b_company", id, { name, status: input.status, priceListId: input.priceListId });
    return { id };
  });
}

export async function deleteCompany(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "customers.write");
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const row = await companyRow(tx, ctx.tenantId, input.id);
    const [order] = await tx.select({ id: schema.b2bOrders.id }).from(schema.b2bOrders).where(and(eq(schema.b2bOrders.tenantId, ctx.tenantId), eq(schema.b2bOrders.companyId, input.id), ne(schema.b2bOrders.status, "draft"))).limit(1);
    if (order) throw bad("This company has orders. Set it to inactive instead.");
    // Unsent drafts belong only to its buyers and go with it.
    await tx.delete(schema.b2bOrders).where(and(eq(schema.b2bOrders.tenantId, ctx.tenantId), eq(schema.b2bOrders.companyId, input.id)));
    await tx.delete(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, ctx.tenantId), eq(schema.b2bCompanies.id, input.id)));
    await audit(tx, ctx, "b2b.company_deleted", "b2b_company", input.id, { name: row.name });
    return { ok: true as const };
  });
}

/** Adds a buyer to a company, creating the customer account if needed, and emails the sign-in instructions. */
export async function addContact(rt: Runtime, ctx: TenantContext, input: { companyId: string; email: string; name: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "customers.write");
  await assertB2bPlan(dbOf(rt), ctx.tenantId);
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad("Enter a valid email address");
  // An existing account that can already sign in only needs to be told; a new or never-activated one has to set a password first.
  let ready = false;
  const companyName = await withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const company = await companyRow(tx, ctx.tenantId, input.companyId);
    let [customer] = await tx.select({ id: schema.customers.id, status: schema.customers.status, ready: sql<boolean>`(${schema.customers.emailVerified} or ${schema.customers.phoneVerified}) and ${schema.customers.passwordHash} is not null` }).from(schema.customers).where(and(eq(schema.customers.tenantId, ctx.tenantId), eq(schema.customers.email, email))).limit(1);
    if (!customer) {
      [customer] = await tx.insert(schema.customers).values({ tenantId: ctx.tenantId, email, name: input.name.trim() }).returning({ id: schema.customers.id, status: schema.customers.status, ready: sql<boolean>`false` });
    }
    ready = Boolean(must(customer).ready);
    if (must(customer).status !== "active") throw bad("This customer is blocked or deleted");
    const [existing] = await tx.select({ companyId: schema.b2bContacts.companyId }).from(schema.b2bContacts).where(and(eq(schema.b2bContacts.tenantId, ctx.tenantId), eq(schema.b2bContacts.customerId, must(customer).id))).limit(1);
    if (existing) throw bad(existing.companyId === input.companyId ? "This person is already a contact" : "This person already buys for another company");
    await tx.insert(schema.b2bContacts).values({ tenantId: ctx.tenantId, companyId: input.companyId, customerId: must(customer).id });
    await audit(tx, ctx, "b2b.contact_added", "b2b_company", input.companyId, { customerId: must(customer).id });
    return company.name;
  });
  await emailBuyer(rt, ctx.tenantId, {
    toEmail: email,
    subject: `You can now order for ${companyName}`,
    lines: ready
      ? [`You have been added as a trade buyer for ${companyName}.`, "Sign in with your existing account and open B2B orders to see your trade prices."]
      : [`You have been added as a trade buyer for ${companyName}.`, "Set your password with the button below (enter this email address), then sign in and open B2B orders in your account."],
    path: ready ? "/account/trade" : "/account/forgot-password",
    ctaLabel: ready ? "Open B2B orders" : "Set your password",
    eventRef: `b2b_invite_${input.companyId}_${email}`,
  });
  return { ok: true as const };
}

export async function removeContact(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "customers.write");
  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const [gone] = await tx.delete(schema.b2bContacts).where(and(eq(schema.b2bContacts.tenantId, ctx.tenantId), eq(schema.b2bContacts.id, input.id))).returning();
    if (!gone) throw notFound("Contact");
    await audit(tx, ctx, "b2b.contact_removed", "b2b_company", gone.companyId, { customerId: gone.customerId });
    return { ok: true as const };
  });
}

/**
 * Who may see trade prices: a verified customer who is a contact of an active company, in a store with B2B switched on
 * whose plan includes it.
 * An unverified address proves nothing, so it never unlocks prices or credit (plan section 3.5).
 */
export async function findBuyer(tx: Tx, tenantId: string, customerId: string) {
  const [row] = await tx
    .select({ company: schema.b2bCompanies, email: schema.customers.email, phone: schema.customers.phone, name: schema.customers.name, emailVerified: schema.customers.emailVerified, phoneVerified: schema.customers.phoneVerified, status: schema.customers.status })
    .from(schema.b2bContacts)
    .innerJoin(schema.b2bCompanies, and(eq(schema.b2bCompanies.tenantId, schema.b2bContacts.tenantId), eq(schema.b2bCompanies.id, schema.b2bContacts.companyId)))
    .innerJoin(schema.customers, and(eq(schema.customers.tenantId, schema.b2bContacts.tenantId), eq(schema.customers.id, schema.b2bContacts.customerId)))
    .where(and(eq(schema.b2bContacts.tenantId, tenantId), eq(schema.b2bContacts.customerId, customerId)))
    .limit(1);
  if (!row || row.company.status !== "active" || row.status !== "active" || !(row.emailVerified || row.phoneVerified)) return null;
  if (!(await readB2bSettings(tx, tenantId)).enabled || !(await b2bPlanIncluded(tx, tenantId))) return null;
  return { customerId, company: row.company, email: String(row.email), phone: row.phone ?? "", name: row.name };
}

export type Buyer = NonNullable<Awaited<ReturnType<typeof findBuyer>>>;
