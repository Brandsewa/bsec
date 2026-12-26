import { createFileRoute, Link } from "@tanstack/react-router";
import { PageSkeleton } from "@bs/ui";
import { CustomerPrivacyScreen } from "@bs/content-admin/settings/CustomerPrivacyScreen.tsx";

export const Route = createFileRoute("/_store/settings/customer-privacy")({
  pendingComponent: () => <PageSkeleton />,
  component: CustomerPrivacySettingsPage,
});

export function CustomerPrivacySettingsPage() {
  return (
    <CustomerPrivacyScreen
      connections={
        <>
          Google Analytics, the Meta Pixel and server-side events are now in{" "}
          <Link to="/settings/connections" className="font-medium text-foreground underline underline-offset-2">
            Connections
          </Link>
          . Your saved IDs have not changed.
        </>
      }
    />
  );
}
