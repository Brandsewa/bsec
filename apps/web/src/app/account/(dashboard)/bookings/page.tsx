import { listMyBookings } from "@bs/domain";
import { MyBookings } from "@/components/bookings/MyBookings.tsx";
import { accountContext } from "@/server/customer-session.ts";

export default async function AccountBookingsPage() {
  const ctx = await accountContext();
  if (!ctx) return null;
  const { db } = ctx.store.rt._db;
  const { bookings, cancelLimitHours } = await listMyBookings(db, ctx.store.tenantId, ctx.customer.id);
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--muted)] p-4 sm:p-5">
      <h2 className="mb-1 text-base font-bold text-foreground">My bookings</h2>
      <p className="mb-3 text-xs text-[var(--muted-foreground)]">You can cancel or move a booking up to {cancelLimitHours} hours before the class.</p>
      <MyBookings bookings={bookings} />
    </div>
  );
}
