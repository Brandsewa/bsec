import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { PageSkeleton } from "@bs/ui";
import { ActivateStore } from "../components/billing/activate-store.tsx";
import { fetchMe } from "../lib/auth.ts";
import { getActiveStoreId, setActiveStoreId } from "../lib/session.ts";

/** The three-plan page during the free trial, from the sidebar's trial card. A store that must pay is shown the same page by `_store`. */
export const Route = createFileRoute("/choose-plan")({
  pendingComponent: () => <PageSkeleton />,
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.fetchQuery({ queryKey: ["me"], queryFn: fetchMe, staleTime: 0 });
    if (!me) throw redirect({ to: "/login" });
    const saved = getActiveStoreId();
    const store = me.stores.find((s) => s.tenantId === saved) ?? me.stores[0] ?? null;
    if (!store || store.paymentRequired) throw redirect({ to: "/" });
    if (!me.support) setActiveStoreId(store.tenantId);
    return { me, store };
  },
  component: ChoosePlanPage,
});

function ChoosePlanPage() {
  const navigate = useNavigate();
  const { store } = Route.useRouteContext();
  return <ActivateStore storeName={store.name} mode="trial" onBack={() => void navigate({ to: "/" })} />;
}
