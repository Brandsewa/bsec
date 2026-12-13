import { redirect } from "next/navigation";

export default function TradeOrdersPage() {
  redirect("/account/trade?tab=purchase-orders");
}
