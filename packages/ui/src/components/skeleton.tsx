import type { ComponentProps } from "react";
import { cn } from "../lib/cn.ts";

/**
 * Skeletons match the final layout so nothing jumps (PLAN §12). Hidden from screen readers;
 * the region that is loading carries aria-busy. Shimmer is off under prefers-reduced-motion (tokens.css).
 */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return <div aria-hidden className={cn("animate-pulse rounded-md bg-muted", className)} {...props} />;
}

export function TableSkeleton({ rows = 10, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div aria-hidden className="overflow-hidden rounded-md border border-border bg-card">
      <div className="flex gap-4 border-b border-border bg-muted/50 px-3 py-2.5">
        {Array.from({ length: columns }, (_, c) => (
          <Skeleton key={c} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex gap-4 border-b border-border-soft px-3 py-3 last:border-0">
          {Array.from({ length: columns }, (_, c) => (
            <Skeleton key={c} className={cn("h-4 flex-1", c === 0 && "flex-[2]")} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function FormSkeleton({ fields = 4 }: { fields?: number }) {
  return (
    <div aria-hidden className="grid gap-6">
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} className="grid gap-2">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-9 w-full max-md:h-touch" />
        </div>
      ))}
    </div>
  );
}

export function MetricCardSkeleton() {
  // The same parts as MetricCard, so a theme that styles the head and body apart draws the placeholder the same way.
  return (
    <div aria-hidden data-slot="metric-card" className="flex min-w-0 flex-col rounded-(--radius-card) border border-border-soft bg-card p-4">
      <div data-slot="metric-head" className="flex items-center">
        <Skeleton className="h-4 w-28" />
      </div>
      <div data-slot="metric-body" className="mt-1 grid gap-2">
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-3 w-24" />
      </div>
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div aria-hidden className="grid gap-6 md:grid-cols-[2fr_1fr]">
      <div className="grid gap-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
      <div className="grid content-start gap-4">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    </div>
  );
}

