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

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant={BADGE_VARIANT[status] ?? "outline"} className={className ? `capitalize ${className}` : "capitalize"}>
      {status.replace(/_/g, " ")}
    </Badge>
  );
}
