import { Card, CardContent, CardHeader, PageContainer, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSection } from "@bs/ui";

/*
 * Loading placeholders that keep the shape of Home and Analytics (figure cards with a head, the orders table, chart cards),
 * so nothing jumps when the figures arrive.
 */

export function KpiSkeleton() {
  return (
    <div aria-hidden data-slot="metric-card" className="flex min-w-0 flex-col rounded-(--radius-card) border border-border-soft bg-card p-4">
      <div data-slot="metric-head" className="flex items-center">
        <Skeleton className="h-4 w-28" />
      </div>
      <div data-slot="metric-body" className="mt-1 flex items-end justify-between gap-3">
        <div className="grid gap-2">
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-3 w-12" />
        </div>
        <Skeleton className="h-8 w-20" />
      </div>
    </div>
  );
}

export function KpiRowSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <KpiSkeleton key={i} />
      ))}
    </div>
  );
}

export function OrdersTableSkeleton() {
  return (
    <Table aria-hidden>
      <TableHeader>
        <TableRow>
          {["Order", "Customer", "Payment", "Fulfillment", "Total"].map((h) => (
            <TableHead key={h}>{h}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {[0, 1, 2, 3, 4].map((row) => (
          <TableRow key={row}>
            {["w-16", "w-24", "w-20", "w-20", "w-12"].map((width, i) => (
              <TableCell key={i}>
                <Skeleton className={`h-4 ${width}`} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function ChartCardSkeleton({ className, height = "h-64" }: { className?: string; height?: string }) {
  return (
    <Card aria-hidden className={className}>
      <CardHeader>
        <Skeleton className="h-4 w-44" />
        <Skeleton className="h-6 w-28" />
      </CardHeader>
      <CardContent>
        <Skeleton className={`w-full ${height}`} />
      </CardContent>
    </Card>
  );
}

function ListSkeleton({ title, rows }: { title: string; rows: number }) {
  return (
    <TableSection title={title}>
      <ul aria-hidden className="divide-y divide-border-soft">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="flex min-h-12 items-center justify-between gap-3 px-4">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-4 w-8" />
          </li>
        ))}
      </ul>
    </TableSection>
  );
}

function HeadingSkeleton() {
  return (
    <div aria-hidden className="grid gap-2">
      <Skeleton className="h-6 w-56" />
      <Skeleton className="h-4 w-80 max-w-full" />
    </div>
  );
}

export function HomeSkeleton() {
  return (
    <PageContainer size="full" aria-busy="true">
      <HeadingSkeleton />
      <KpiRowSkeleton />
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <TableSection className="xl:col-span-2" title="Latest orders">
          <OrdersTableSkeleton />
        </TableSection>
        <ListSkeleton title="Needs attention" rows={5} />
      </div>
      <ChartCardSkeleton />
    </PageContainer>
  );
}

export function AnalyticsBodySkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
        {Array.from({ length: 10 }, (_, i) => (
          <KpiSkeleton key={i} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCardSkeleton className="xl:col-span-2" />
        <ListSkeleton title="Total sales breakdown" rows={7} />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <ChartCardSkeleton key={i} height="h-56" />
        ))}
      </div>
    </div>
  );
}

export function AnalyticsSkeleton() {
  return (
    <PageContainer size="full">
      <HeadingSkeleton />
      <div aria-hidden className="flex flex-wrap gap-2">
        {["w-44", "w-52", "w-36"].map((width) => (
          <Skeleton key={width} className={`h-8 rounded-full ${width}`} />
        ))}
      </div>
      <AnalyticsBodySkeleton />
    </PageContainer>
  );
}
