import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { PageSkeleton } from "@bs/ui";

// The editor is a large bundle: load it only when someone opens this route.
const ThemeCopyEditor = lazy(() => import("../../../../components/page-editor/ThemeCopyEditor.tsx"));

export const Route = createFileRoute("/_editor/online-store/themes/$copyId")({
  pendingComponent: () => <PageSkeleton />,
  component: ThemeCopyRoute,
});

function ThemeCopyRoute() {
  const { copyId } = Route.useParams();
  const { store } = Route.useRouteContext();
  const canPublish = store?.permissions.includes("theme.publish") ?? false;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ThemeCopyEditor key={copyId} copyId={copyId} canPublish={canPublish} storeName={store?.name} />
    </Suspense>
  );
}
