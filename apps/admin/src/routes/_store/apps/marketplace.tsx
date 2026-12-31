import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PageContainer, PageHeader, PageSkeleton, ScrollTabs } from "@bs/ui";
import { FindTab } from "../../../components/marketplace/find-tab.tsx";
import { DropshipTab } from "../../../components/marketplace/dropship-tab.tsx";
import { PurchasesTab } from "../../../components/marketplace/purchases-tab.tsx";
import { MySellersTab } from "../../../components/marketplace/my-sellers-tab.tsx";
import { SellingTab } from "../../../components/marketplace/selling-tab.tsx";

const TABS = [
  { id: "find", label: "Find products" },
  { id: "sellers", label: "My sellers" },
  { id: "purchases", label: "My purchases" },
  { id: "dropship", label: "Dropship" },
  { id: "selling", label: "Selling" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export const Route = createFileRoute("/_store/apps/marketplace")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab; list?: string } => ({
    ...(TABS.some((t) => t.id === s.tab) ? { tab: s.tab as Tab } : {}),
    ...(typeof s.list === "string" ? { list: s.list } : {}),
  }),
  pendingComponent: () => <PageSkeleton />,
  component: MarketplacePage,
});

function MarketplacePage() {
  const { tab = "find", list } = Route.useSearch();
  const navigate = useNavigate();
  return (
    <PageContainer size="full">
      <PageHeader title="Marketplace" description="Buy from other stores, or publish your price lists for them to buy from." />
      <ScrollTabs tabs={TABS} value={tab} onChange={(v) => void navigate({ to: "/apps/marketplace", search: { tab: v as Tab } })} />
      {tab === "find" ? <FindTab /> : tab === "sellers" ? <MySellersTab /> : tab === "purchases" ? <PurchasesTab /> : tab === "dropship" ? <DropshipTab /> : <SellingTab priceListId={list} />}
    </PageContainer>
  );
}
