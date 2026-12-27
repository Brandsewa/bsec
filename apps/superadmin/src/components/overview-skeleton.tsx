import { MetricCardsSkeleton, PageContainer, Skeleton } from "@bs/ui";

/** The Overview while it loads, in the same places as the real page, so nothing jumps when the figures arrive. */
export function OverviewSkeleton() {
  const panel = (height: string) => (
    <div className="rounded-(--radius-card) border border-border-soft bg-card p-4">
      <Skeleton className="mb-4 h-4 w-48" />
      <Skeleton className={`w-full ${height}`} />
    </div>
  );
  return (
    <PageContainer size="full" aria-busy="true">
      <div aria-hidden className="grid gap-2">
        <Skeleton className="h-6 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div aria-hidden className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]">
        <div className="grid grid-cols-1 gap-4">
          <MetricCardsSkeleton count={8} />
          {panel("h-56")}
          {panel("h-56")}
        </div>
        {panel("h-40")}
      </div>
    </PageContainer>
  );
}
