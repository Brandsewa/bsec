import { lazy, Suspense } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { MetricCard, Skeleton } from "@bs/ui";
import { change } from "../../lib/analytics-range.ts";

// The chart code is loaded only when a trend line is drawn (docs/ANALYTICS-PLAN.md).
const KpiSparkline = lazy(() => import("./overview-charts.tsx").then((m) => ({ default: m.KpiSparkline })));

export type Metric = { value: number; previous: number | null };

/** The change against the comparison period. `invert` flips the colour for figures where a rise is bad news. */
export function Delta({ metric, invert = false }: { metric: Metric; invert?: boolean }) {
  const c = change(metric.value, metric.previous);
  if (!c) return null;
  const Icon = c.trend === "up" ? ArrowUpRight : c.trend === "down" ? ArrowDownRight : Minus;
  const good = invert ? c.trend === "down" : c.trend === "up";
  const tone = c.trend === "neutral" ? "text-muted-foreground" : good ? "text-success" : "text-destructive";
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${tone}`}>
      <Icon className="size-3.5" aria-hidden />
      {c.text}
    </span>
  );
}

/** A KPI card: figure, change and, when there is a day-by-day series for it, its trend line. */
export function Kpi({ label, value, metric, series, previous }: { label: string; value: string; metric: Metric; series?: number[]; previous?: number[] | null | undefined }) {
  const trend = change(metric.value, metric.previous)?.trend ?? "neutral";
  const color = trend === "up" ? "var(--success)" : trend === "down" ? "var(--destructive)" : "var(--muted-foreground)";
  return (
    <MetricCard
      label={label}
      value={value}
      description={<Delta metric={metric} />}
      spark={
        series && series.some((v) => v > 0) ? (
          <Suspense fallback={<Skeleton className="h-8 w-20 shrink-0" />}>
            <KpiSparkline values={series} previous={previous ?? null} color={color} />
          </Suspense>
        ) : undefined
      }
    />
  );
}
