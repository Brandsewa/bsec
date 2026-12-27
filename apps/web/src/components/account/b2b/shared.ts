/** Small helpers shared by the trade ordering screens. No library: these pages keep the storefront's JavaScript light. */
export const inr = (minor: number) => `₹${(minor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The notice shown while a purchase order is below its price list's minimum, or null. */
export const minOrderNotice = (total: number, minimum: number) =>
  total < minimum ? `Minimum order value ${inr(minimum)} not reached. Add ${inr(minimum - total)} more to send your purchase order.` : null;

export const STAGE_TEXT: Record<string, string> = {
  draft: "Draft",
  po_submitted: "Sent to seller",
  so_sent: "Sales order ready",
  change_requested: "Change asked",
  expired: "Expired",
  declined: "Declined",
  cancelled: "Cancelled",
  confirmed: "Order placed",
  dispatched: "Dispatched",
  delivered: "Delivered",
  closed: "Closed",
};

export async function b2bPost<T = { ok: boolean }>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/storefront/b2b", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return data as T;
}

// 16px on phones: a smaller field makes iOS zoom the page on focus
export const inputClass = "w-full rounded-md border border-[var(--border)] bg-white px-2.5 py-1.5 text-base text-[var(--foreground)] sm:text-[13px]";
export const buttonClass = "min-h-10 rounded-md bg-[var(--foreground)] px-3 py-1.5 text-[12.5px] font-medium sm:min-h-8 text-[var(--background)] disabled:opacity-50";
export const quietButtonClass = "min-h-10 rounded-md border border-[var(--border)] bg-white px-3 py-1.5 text-[12.5px] font-medium sm:min-h-8 text-[var(--foreground)] disabled:opacity-50";
// The account area's off-white (its --muted), the same surface as the sidebar.
export const cardClass = "rounded-lg border border-[var(--border)] bg-[var(--muted)] p-4";
export const PAGE_SIZES = [10, 25, 50];
/** One height for every filter and pager control. */
export const smallControlClass = "h-8! rounded-md text-xs! py-0!";
export const smallButtonClass = "min-h-9 rounded-md border border-[var(--border)] bg-white px-2.5 py-1 leading-7 text-xs sm:min-h-8 sm:leading-6 font-medium text-[var(--foreground)] disabled:opacity-50";
export const tableBoxClass = "overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--muted)]";
export const tableClass = "w-full border-collapse text-sm";
export const thClass = "border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--foreground)_4%,var(--muted))] px-3 py-2 text-left text-xs font-semibold whitespace-nowrap";
export const tdClass = "border-b border-[var(--border)] px-3 py-2 align-top";

export function toPaise(value: string): number | null {
  const cleaned = value.replaceAll(",", "").trim();
  return /^\d+(\.\d{1,2})?$/.test(cleaned) ? Math.round(Number(cleaned) * 100) : null;
}
