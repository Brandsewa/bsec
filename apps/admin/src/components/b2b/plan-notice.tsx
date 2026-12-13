import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button, SectionCard } from "@bs/ui";
import { orpc } from "../../lib/orpc.ts";

/**
 * True unless the server says this store's plan has no B2B. The server refuses the actions itself; this only explains why.
 * While loading, or for staff who may not read the B2B settings, nothing is hidden.
 */
export function useB2bPlanIncluded(): boolean {
  const settings = useQuery({ ...orpc.admin.b2b.settings.get.queryOptions({}), retry: false });
  return settings.data?.planIncluded !== false;
}

export function B2bPlanNotice() {
  if (useB2bPlanIncluded()) return null;
  return (
    <SectionCard
      title="B2B ordering is on the Growth plan and above"
      description="Your companies, price lists and orders are kept. Until you upgrade, trade buyers shop as ordinary customers and no new trade orders can be made. You can still record payments and answer claims on orders already placed."
    >
      <Button nativeButton={false} render={<Link to="/settings/plan-and-billing" />}>View plans</Button>
    </SectionCard>
  );
}
