import type { ComponentType, ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "../lib/cn.ts";

export interface MetricCardProps {
  label: string;
  value: ReactNode;
  change?: {
    value: ReactNode;
    trend?: "up" | "down" | "neutral";
  };
  description?: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  action?: ReactNode;
  /** A small trend line shown beside the figure. */
  spark?: ReactNode;
  className?: string;
}

/**
 * One figure with its change, in the compact style of the store Analytics page (owner decision 2026-12-24): a small plain label, the
 * figure, and the change beside it as coloured text.
 */
export function MetricCard({ label, value, change, description, icon: Icon, action, spark, className }: MetricCardProps) {
  const trend = change?.trend ?? "neutral";
  const Arrow = trend === "up" ? ArrowUpRight : trend === "down" ? ArrowDownRight : Minus;

  return (
    <div data-slot="metric-card" className={cn("flex min-w-0 flex-col rounded-(--radius-card) border border-border-soft bg-card p-4 shadow-xs", className)}>
      <div data-slot="metric-head" className="flex items-center justify-between gap-2">
        <span className="min-w-0 text-sm text-muted-foreground">{label}</span>
        {Icon ? <Icon className="size-4 shrink-0 text-faint-foreground" aria-hidden /> : null}
      </div>
      <div data-slot="metric-body" className="mt-1 flex items-center justify-between gap-3">
        <div className="min-w-0">
      <div className="flex flex-wrap items-baseline gap-x-2 text-lg font-semibold tabular-nums text-foreground">
        {value}
        {change ? (
          <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", trend === "up" && "text-success", trend === "down" && "text-destructive", trend === "neutral" && "text-muted-foreground")}>
            <Arrow className="size-3.5" aria-hidden />
            {change.value}
          </span>
        ) : null}
      </div>
      {description || action ? (
        <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          {description ? <span>{description}</span> : <span />}
          {action}
        </div>
      ) : null}
        </div>
        {spark}
      </div>
    </div>
  );
}
