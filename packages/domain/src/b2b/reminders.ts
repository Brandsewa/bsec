import { and, eq } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { rupees } from "./common.ts";
import { b2bPlanIncluded } from "./entitlement.ts";
import { balanceDueDate, computeMoney, istDay, loadClaims, loadDelivery, loadPayments } from "./money.ts";
import { readB2bSettings } from "./settings.ts";

export interface ReminderEmail {
  tenantId: string;
  toEmail: string;
  subject: string;
  lines: string[];
  path: string;
  ctaLabel: string;
  eventRef: string;
}

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

/** Three days before, on the day, then weekly while late. */
export function reminderDue(daysToDue: number): boolean {
  return daysToDue === 3 || daysToDue === 0 || (daysToDue < 0 && -daysToDue % 7 === 1);
}

/**
 * The daily balance reminder to trade buyers (plan "Later"). Each mail has an event reference for that order, person and
 * day, so a repeated run sends nothing twice.
 */
export async function runB2bReminderSweep(db: Db, send: (email: ReminderEmail) => Promise<unknown>, tenantId?: string, now = new Date()): Promise<{ sent: number }> {
  const tenants = tenantId ? [{ id: tenantId }] : await db.select({ id: schema.tenants.id }).from(schema.tenants);
  const today = istDay(now);
  let sent = 0;
  for (const tenant of tenants) {
    const emails = await withTenant(db, tenant.id, async (tx) => {
      // The buyer cannot open the order on a plan without B2B, so no reminder links them to it.
      if (!(await readB2bSettings(tx, tenant.id)).enabled || !(await b2bPlanIncluded(tx, tenant.id))) return [];
      const orders = await tx.select().from(schema.b2bOrders).where(and(eq(schema.b2bOrders.tenantId, tenant.id), eq(schema.b2bOrders.status, "placed")));
      const out: ReminderEmail[] = [];
      for (const order of orders) {
        const delivery = await loadDelivery(tx, tenant.id, order.orderId);
        if (delivery?.orderStatus === "cancelled") continue;
        const due = balanceDueDate(order, delivery);
        if (!due) continue;
        const days = dayNumber(istDay(due)) - dayNumber(today);
        if (!reminderDue(days)) continue;
        const money = computeMoney(order, await loadPayments(tx, tenant.id, order.id), await loadClaims(tx, tenant.id, order.id), delivery?.orderStatus ?? null, due);
        const amount = money.owed - money.submitted - money.openClaim;
        if (amount <= 0) continue;
        const contacts = await tx
          .select({ email: schema.customers.email })
          .from(schema.b2bContacts)
          .innerJoin(schema.customers, and(eq(schema.customers.tenantId, schema.b2bContacts.tenantId), eq(schema.customers.id, schema.b2bContacts.customerId)))
          .where(and(eq(schema.b2bContacts.tenantId, tenant.id), eq(schema.b2bContacts.companyId, order.companyId), eq(schema.customers.status, "active")));
        const when = days > 0 ? `in ${days} days` : days === 0 ? "today" : `${-days} days ago`;
        for (const contact of contacts) {
          const email = String(contact.email);
          out.push({
            tenantId: tenant.id,
            toEmail: email,
            subject: days < 0 ? `Payment overdue on ${order.number}` : `Payment due on ${order.number}`,
            lines: [`${rupees(amount)} on order ${order.number} ${days < 0 ? "was" : "is"} due ${when}.`, "Open the order to pay, or to tell the seller about a problem."],
            path: `/account/trade/orders/${order.id}`,
            ctaLabel: "Open order",
            eventRef: `b2b_due_${order.id}_${today}_${email}`,
          });
        }
      }
      return out;
    });
    for (const email of emails) await send(email);
    sent += emails.length;
  }
  return { sent };
}
