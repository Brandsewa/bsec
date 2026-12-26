import { createFileRoute } from "@tanstack/react-router";
import { PageSkeleton } from "@bs/ui";
import { SupplierAppPage } from "../../../components/supplier/supplier-app.tsx";

export const Route = createFileRoute("/_store/apps/roastify")({
  pendingComponent: () => <PageSkeleton />,
  component: () => <SupplierAppPage provider="roastify" />,
});
