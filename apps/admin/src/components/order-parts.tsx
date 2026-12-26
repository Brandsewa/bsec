import { Badge } from "@bs/ui";
import { formatMoney } from "@bs/contracts/money";

/**
 * Minor units → formatted money. Accepts optional currency (defaults to "INR").
 */
export const money = (minor: number, currency = "INR") => formatMoney(minor, currency);


const BADGE_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline" | "success" | "warning"> = {
  paid: "success",
  cod_collected: "success",
  fulfilled: "success",
  delivered: "success",
  pending: "warning",
  cod_pending: "warning",
  unfulfilled: "secondary",
  partially_fulfilled: "secondary",
  failed: "destructive",
  rto: "destructive",
  cancelled: "destructive",
  refunded: "outline",
  active: "success",
  scheduled: "secondary",
  expired: "outline",
  disabled: "destructive",
};

/** Status tag on phones (owner, 2026-12-12): small text with tight padding, so several wrap cleanly. */
export const PHONE_TAG = "h-auto px-1 py-px text-[9px]";

const ACRONYMS: Record<string, string> = { cod: "COD", rto: "RTO", pos: "POS", gst: "GST", b2b: "B2B" };

/** Formats status slugs like `cod_collected` as `COD collected` and `rto` as `RTO`. */
export function formatStatusLabel(status: string): string {
  const words = status.replace(/_/g, " ").trim().split(/\s+/).filter(Boolean);
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (ACRONYMS[lower]) return ACRONYMS[lower];
      return index === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join(" ");
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant={BADGE_VARIANT[status] ?? "outline"} className={className}>
      {formatStatusLabel(status)}
    </Badge>
  );
}
