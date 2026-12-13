import { redirect } from "next/navigation";

export default function TradeStatementPage() {
  redirect("/account/trade?tab=statement");
}
