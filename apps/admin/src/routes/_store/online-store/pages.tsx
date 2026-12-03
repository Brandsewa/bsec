import { createFileRoute } from "@tanstack/react-router";
import { PageSkeleton, TableSkeleton } from "@bs/ui";
import { PagesScreen } from "@bs/content-admin/pages/PagesScreen.tsx";
import { useCreateIntent, useSearchText } from "../../../lib/url-intents.ts";
import { useState } from "react";

export const Route = createFileRoute("/_store/online-store/pages")({
  pendingComponent: () => (
    <PageSkeleton>
      <TableSkeleton rows={6} columns={5} />
    </PageSkeleton>
  ),
  component: PagesPage,
});

export function PagesPage() {
  const [search] = useSearchText();
  const [createRequest, setCreateRequest] = useState(0);
  useCreateIntent("content.write", () => setCreateRequest((n) => n + 1));
  return <PagesScreen search={search} createRequest={createRequest} />;
}
