import { createFileRoute, Link, useRouteContext } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, CheckCircle2, HardDrive, Info, ShieldCheck, Sparkles } from "lucide-react";
import { EmptyState, FormSkeleton, PageSkeleton } from "@bs/ui";
import { Badge } from "@bs/ui";
import { Button } from "@bs/ui";
import { SettingsCard, SettingsPageFrame } from "../../../components/settings/settings-page.tsx";
import { orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";

export const Route = createFileRoute("/_store/settings/storage")({
  pendingComponent: () => <PageSkeleton />,
  component: StoragePage,
});

const TITLE = "Storage";
const DESCRIPTION = "View media storage usage, plan limits, and file breakdowns across your store.";

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

const KIND_LABELS: Record<string, { label: string; description: string }> = {
  product_images: { label: "Product images", description: "Catalog photos and variant gallery images" },
  brand_assets: { label: "Brand assets", description: "Logos, favicons, and social share graphics" },
  theme_assets: { label: "Theme assets", description: "Storefront banners and template illustrations" },
  other: { label: "Other media", description: "Additional uploaded store files" },
};

export function StoragePage() {
  const query = useQuery(orpc.admin.storageUsage.get.queryOptions());
  const routeContext = useRouteContext({ strict: false }) as { store?: { role?: string } } | undefined;
  const isOwner = routeContext?.store?.role === "store_owner";

  if (query.isLoading) {
    return (
      <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
        <SettingsCard>
          <FormSkeleton />
        </SettingsCard>
      </SettingsPageFrame>
    );
  }

  if (query.isError || !query.data) {
    const err = query.error as { code?: string; status?: number; data?: { code?: string } } | null;
    const isDisabled =
      err?.code === "SERVICE_UNAVAILABLE" ||
      err?.data?.code === "FEATURE_DISABLED" ||
      err?.status === 503 ||
      /disabled/i.test(errorMessage(query.error));

    return (
      <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
        <SettingsCard>
          <EmptyState
            icon={isDisabled ? HardDrive : AlertTriangle}
            title={isDisabled ? "Storage usage is not enabled" : "Could not load storage usage"}
            description={
              isDisabled
                ? "The storage usage breakdown is currently turned off for this store. Contact platform support if you need it enabled."
                : errorMessage(query.error)
            }
            action={isDisabled ? undefined : <Button onClick={() => void query.refetch()}>Try again</Button>}
          />
        </SettingsCard>
      </SettingsPageFrame>
    );
  }

  const {
    usedBytes,
    limitBytes,
    mediaCount,
    percentUsed,
    state,
    providerLabel,
    publicMediaConfigured,
    maxUploadBytes,
    breakdown,
  } = query.data;

  const stateBadgeVariant: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
    ok: "secondary",
    warning: "outline",
    critical: "destructive",
    over: "destructive",
  };

  const stateLabels: Record<string, string> = {
    ok: "Healthy (<80%)",
    warning: "Warning (80-95%)",
    critical: "Near Limit (>95%)",
    over: "Quota Exceeded (>100%)",
  };

  const progressPercent = percentUsed !== null ? Math.min(Math.max(percentUsed, 0), 100) : 0;

  return (
    <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
      {/* Storage Overview Meter */}
      <SettingsCard
        title="Storage quota"
        description="Media uploads compared against current subscription limit"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-2xl font-bold tracking-tight text-foreground">
                {formatBytes(usedBytes)}
              </span>
              <span className="text-sm text-muted-foreground">
                {limitBytes !== null ? ` of ${formatBytes(limitBytes)} used` : " used (unlimited)"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={stateBadgeVariant[state] ?? "secondary"} className="font-medium text-xs">
                {stateLabels[state] ?? state}
              </Badge>
              {percentUsed !== null && (
                <span className="text-sm font-semibold text-muted-foreground" aria-label={`${percentUsed}% of storage used`}>
                  {percentUsed}%
                </span>
              )}
            </div>
          </div>

          {/* Accessible Visual Progress Meter */}
          <div
            className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={percentUsed ?? 0}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Storage usage progress"
          >
            <div
              className={`h-full transition-all ${
                state === "over" || state === "critical"
                  ? "bg-destructive"
                  : state === "warning"
                    ? "bg-warning"
                    : "bg-primary"
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {state === "over" && (
            <div className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive" role="alert">
              <AlertCircle className="size-4 shrink-0 mt-0.5" aria-hidden />
              <div>
                <p className="font-semibold">Storage quota exceeded</p>
                <p className="text-destructive/90">
                  Your store has exceeded its storage limit. New image and asset uploads will be refused until you delete unneeded media or upgrade your plan.
                </p>
              </div>
            </div>
          )}

          {state === "critical" && (
            <div className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft p-3 text-xs text-warning" role="alert">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden />
              <div>
                <p className="font-semibold">Storage almost full</p>
                <p className="text-warning">
                  You are approaching your plan limit. Consider cleaning up old images or requesting a larger plan to prevent upload disruptions.
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between text-xs text-muted-foreground pt-1">
            <span>Total assets: <strong>{mediaCount.toLocaleString()}</strong> items</span>
            <span>Maximum single file upload: <strong>{formatBytes(maxUploadBytes)}</strong></span>
          </div>

          {isOwner && (
            <div className="pt-1">
              <Link to="/settings/plan-and-billing">
                <Button variant="outline" size="sm" className="gap-1.5 text-xs">
                  <Sparkles className="size-3.5 text-primary" aria-hidden />
                  Request a larger plan
                </Button>
              </Link>
            </div>
          )}
        </div>
      </SettingsCard>

      {/* Category Breakdown */}
      <SettingsCard
        title="Asset breakdown"
        description="Usage grouped by asset type across originals and variants"
      >
        <div className="divide-y divide-border rounded-lg border border-border">
          {breakdown.map((item) => {
            const info = KIND_LABELS[item.kind] ?? { label: item.kind, description: "Other uploads" };
            const itemPercent = usedBytes > 0 ? Math.round((item.bytes / usedBytes) * 100) : 0;
            return (
              <div key={item.kind} className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 gap-2">
                <div>
                  <p className="text-xs font-semibold text-foreground">{info.label}</p>
                  <p className="text-[11px] text-muted-foreground">{info.description}</p>
                </div>
                <div className="text-right sm:text-right">
                  <span className="text-xs font-semibold text-foreground">{formatBytes(item.bytes)}</span>
                  <span className="text-[11px] text-muted-foreground ml-2">
                    ({item.count.toLocaleString()} files, {itemPercent}%)
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </SettingsCard>

      {/* Infrastructure & Retention Details */}
      <SettingsCard
        title="Storage & retention policy"
        description="File storage engine, CDN caching, and cleanup policy"
      >
        <div className="space-y-3 text-xs text-muted-foreground">
          <div className="flex items-start gap-2.5">
            <HardDrive className="size-4 text-foreground shrink-0 mt-0.5" aria-hidden />
            <div>
              <p className="font-semibold text-foreground">Storage provider</p>
              <p className="mt-0.5">{providerLabel} with distributed global edge CDN delivery.</p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" aria-hidden />
            <div>
              <p className="font-semibold text-foreground">CDN delivery</p>
              <p className="mt-0.5">
                {publicMediaConfigured
                  ? "Public media CDN is active and serving optimized WebP/AVIF images to shoppers."
                  : "Standard edge media delivery is configured."}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <ShieldCheck className="size-4 text-foreground shrink-0 mt-0.5" aria-hidden />
            <div>
              <p className="font-semibold text-foreground">Isolated private data</p>
              <p className="mt-0.5">
                Private customer return photos and sensitive documents are stored in dedicated isolated storage.
                They are neither exposed publicly nor counted towards this storefront media quota.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <Info className="size-4 text-foreground shrink-0 mt-0.5" aria-hidden />
            <div>
              <p className="font-semibold text-foreground">Automatic retention pruning</p>
              <p className="mt-0.5">
                When products or brand assets are permanently removed, orphaned files are purged by scheduled platform maintenance sweeps to keep your quota tidy.
              </p>
            </div>
          </div>
        </div>
      </SettingsCard>
    </SettingsPageFrame>
  );
}
