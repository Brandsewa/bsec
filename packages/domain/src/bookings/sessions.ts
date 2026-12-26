/** Turns a weekly class into dated sessions, 90 days ahead. Safe to run again: a date is generated once. */
import { and, eq } from "drizzle-orm";
import { schema } from "@bs/db";
import type { Tx } from "./places.ts";
import { addDays, isoWeekday, localDate, zonedToUtc } from "./time.ts";

export const HORIZON_DAYS = 90;

export async function generateSessions(tx: Tx, tenantId: string, cls: typeof schema.bookingClasses.$inferSelect, now = new Date()): Promise<number> {
  if (cls.status !== "active" || !cls.weeklyTime || !cls.startsOn || cls.weekdays.length === 0) return 0;
  const today = localDate(now, cls.timezone);
  const last = addDays(today, HORIZON_DAYS);
  const rows: Array<typeof schema.classSessions.$inferInsert> = [];
  for (let date = cls.startsOn > today ? cls.startsOn : today; date <= last && (!cls.endsOn || date <= cls.endsOn); date = addDays(date, 1)) {
    if (!cls.weekdays.includes(isoWeekday(date))) continue;
    const startsAt = zonedToUtc(date, cls.weeklyTime, cls.timezone);
    if (startsAt <= now) continue;
    rows.push({ tenantId, classId: cls.id, localDate: date, startsAt, durationMinutes: cls.durationMinutes, capacity: cls.capacity });
  }
  if (rows.length === 0) return 0;
  const made = await tx.insert(schema.classSessions).values(rows).onConflictDoNothing().returning({ id: schema.classSessions.id });
  return made.length;
}

export async function generateAllSessions(tx: Tx, tenantId: string): Promise<number> {
  const classes = await tx.select().from(schema.bookingClasses).where(and(eq(schema.bookingClasses.tenantId, tenantId), eq(schema.bookingClasses.status, "active")));
  let n = 0;
  for (const c of classes) n += await generateSessions(tx, tenantId, c);
  return n;
}
