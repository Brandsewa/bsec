import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, CheckCircle2, CircleAlert, Copy, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge, Button, EmptyState, PageSkeleton, TableSkeleton, Tabs, TabsContent, TabsList, TabsTrigger, toast } from "@bs/ui";
import { SettingsCard, SettingsPageFrame } from "../../../components/settings/settings-page.tsx";
import { orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";

export const Route = createFileRoute("/_store/settings/seo")({
  pendingComponent: () => <PageSkeleton />,
  component: SeoHealthPage,
});

const STATUS = {
  ok: { icon: CheckCircle2, label: "Good", className: "text-success" },
  warn: { icon: CircleAlert, label: "Could be better", className: "text-warning" },
  fail: { icon: XCircle, label: "Needs attention", className: "text-destructive" },
} as const;

const LINK_KIND_LABEL = {
  broken: "Page not found",
  platform_host: "Preview address",
  shopify_checkout: "Old checkout link",
  www_host: "www not connected",
} as const;

const LINK_WHERE_LABEL = { menu: "the menu", page: "the page", blog: "the blog post", product: "the product", collection: "the collection", category: "the category" } as const;

/** A value with a copy button. The result is shown and read out from a status line beside the button, never inside it. */
function CopyField({ value, label }: { value: string; label: string }) {
  const [result, setResult] = useState<"Copied" | "Copy failed" | "">("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    let next: "Copied" | "Copy failed" = "Copied";
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      next = "Copy failed";
    }
    window.clearTimeout(timer.current);
    setResult(next);
    timer.current = window.setTimeout(() => setResult(""), 2000);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/40 px-2 py-1">
      <code className="min-w-0 flex-1 break-all text-xs">{value}</code>
      <span role="status" className="text-xs text-muted-foreground">
        {result}
      </span>
      <Button type="button" variant="ghost" size="sm" aria-label={`Copy ${label}`} onClick={() => void copy()}>
        {result === "Copied" ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      </Button>
    </div>
  );
}

/** The store's product feed and how to hand it to Google (docs/AGENT-READINESS-PLAN.md B2). */
function ProductFeedCard({ url }: { url: string | null }) {
  return (
    <SettingsCard title="Google product feed" description="Google Merchant Center can read your products from this address and keep price and stock up to date. Listings can be free.">
      {url ? (
        <>
          <CopyField value={url} label="product feed address" />
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Create a Google Merchant Center account, then verify and claim your store&apos;s website there.</li>
            <li>Add your products from a file link, paste the address above and have it fetched every day.</li>
            <li>Set your delivery charges and return policy in Merchant Center, the same as in this store.</li>
            <li>After a few days, check Merchant Center for products that need attention.</li>
          </ol>
          <p className="mt-3 text-sm text-muted-foreground">Digital products, price-on-request products and products without a picture are not in the feed.</p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Your feed turns on once your store is live and open to search engines.</p>
      )}
    </SettingsCard>
  );
}

/** Links in menus and published pages that lead nowhere, with what to do about each. Read-only. */
function BrokenLinksCard() {
  const links = useQuery(orpc.admin.seo.links.queryOptions());
  const queryClient = useQueryClient();
  const createRedirect = useMutation(orpc.admin.redirects.create.mutationOptions());
  const [done, setDone] = useState<Record<string, true>>({});
  // One click saves a permanent redirect from the old address to the page the link most likely meant (Settings > Redirects lists it).
  const redirect = (from: string, to: string) =>
    createRedirect.mutate(
      { from, to, status: 301 },
      {
        onSuccess: () => {
          setDone((d) => ({ ...d, [from]: true }));
          void queryClient.invalidateQueries({ queryKey: orpc.admin.redirects.key() });
          toast.success("Redirect saved. It starts working within half a minute.");
        },
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  const problems = links.data?.problems ?? [];
  return (
    <SettingsCard
      title="Links that lead nowhere"
      description={
        links.data
          ? problems.length === 0
            ? `We read ${links.data.scanned} links in your menus and pages and found no problems.`
            : `${problems.length}${links.data.truncated ? "+" : ""} of ${links.data.scanned} links need fixing. Edit the link where it is used, or add a redirect.`
          : "Checks the links in your menus and published pages against what your store really has."
      }
    >
      {links.isLoading ? (
        <TableSkeleton rows={3} columns={2} />
      ) : links.isError ? (
        <EmptyState icon={AlertTriangle} title="Could not check your links" description={errorMessage(links.error)} action={<Button onClick={() => void links.refetch()}>Try again</Button>} />
      ) : problems.length === 0 ? null : (
        <ul className="divide-y divide-border/60">
          {problems.map((p) => (
            <li key={`${p.where.type}|${p.where.label}|${p.link}`} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{LINK_KIND_LABEL[p.kind]}</Badge>
                <code className="break-all text-xs">{p.link}</code>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                In {LINK_WHERE_LABEL[p.where.type]} <span className="font-medium text-foreground">{p.where.label}</span>. {p.hint}
              </p>
              {p.kind === "broken" && p.from && p.suggestion ? (
                done[p.from] ? (
                  <p className="mt-2 text-sm text-success">Redirect saved: {p.from} now goes to {p.suggestion}.</p>
                ) : (
                  <Button className="mt-2" variant="outline" size="sm" disabled={createRedirect.isPending} onClick={() => redirect(p.from as string, p.suggestion as string)}>
                    Redirect {p.from} to {p.suggestion}
                  </Button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {problems.some((p) => p.kind === "broken") ? (
        <div className="mt-4">
          <Button variant="outline" size="sm" nativeButton={false} render={<Link to="/settings/redirects" />}>
            Add a redirect
          </Button>
        </div>
      ) : null}
    </SettingsCard>
  );
}

const NOINDEX_TYPE = { category: "Category", collection: "Collection", product: "Product", blog: "Blog post" } as const;

/** Pages the storefront asks search engines to skip, and why, so a missing page in search results can be explained. */
function KeptOutCard({ data }: { data: { total: number; items: Array<{ type: keyof typeof NOINDEX_TYPE; name: string; path: string; reason: string }> } }) {
  return (
    <SettingsCard
      title="Pages kept out of search"
      description={
        data.total === 0
          ? "Nothing on your store is hidden from search engines."
          : `${data.total} ${data.total === 1 ? "page is" : "pages are"} marked to stay out of search results. Empty categories and collections are skipped automatically; add products to bring them back.`
      }
    >
      {data.total === 0 ? null : (
        <ul className="divide-y divide-border/60">
          {data.items.map((i) => (
            <li key={`${i.type}|${i.path}`} className="flex flex-wrap items-center gap-2 py-2.5 first:pt-0 last:pb-0">
              <Badge variant="secondary">{NOINDEX_TYPE[i.type]}</Badge>
              <span className="text-sm font-medium">{i.name}</span>
              <code className="break-all text-xs text-muted-foreground">{i.path}</code>
              <span className="basis-full text-xs text-muted-foreground">{i.reason}</span>
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}

export function SeoHealthPage() {
  const health = useQuery(orpc.admin.seo.health.queryOptions());
  const checks = health.data?.checks ?? [];
  const attention = checks.filter((c) => c.status !== "ok").length;

  return (
    <SettingsPageFrame
      title="SEO health"
      description="What search engines and AI assistants can see on your store, and what to add so shoppers find you. Nothing here changes your store."
    >
      {health.isLoading ? (
        <SettingsCard>
          <TableSkeleton rows={6} columns={2} />
        </SettingsCard>
      ) : health.isError ? (
        <SettingsCard>
          <EmptyState icon={AlertTriangle} title="Could not load the report" description={errorMessage(health.error)} action={<Button onClick={() => void health.refetch()}>Try again</Button>} />
        </SettingsCard>
      ) : (
        <>
          <SettingsCard title="Summary" description={attention === 0 ? "Everything we check looks good." : `${attention} ${attention === 1 ? "thing" : "things"} to look at.`}>
            <p className="text-sm text-muted-foreground">
              <span className="text-2xl font-semibold text-foreground">{health.data?.indexablePageCount ?? 0}</span> pages are listed in your sitemap for search engines.
            </p>
          </SettingsCard>
          <Tabs defaultValue="checks">
            <div className="max-w-full overflow-x-auto [scrollbar-width:none]">
              <TabsList>
                <TabsTrigger value="checks">Checks{attention ? ` (${attention})` : ""}</TabsTrigger>
                <TabsTrigger value="feed">Google feed</TabsTrigger>
                <TabsTrigger value="hidden">Kept out of search</TabsTrigger>
                <TabsTrigger value="links">Broken links</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="checks">
          <SettingsCard title="Checks">
            <ul className="divide-y divide-border">
              {checks.map((c) => {
                const s = STATUS[c.status];
                return (
                  <li key={c.id} className="flex flex-wrap items-start gap-3 py-3 first:pt-0 last:pb-0">
                    <s.icon className={`mt-0.5 size-5 shrink-0 ${s.className}`} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium">{c.label}</p>
                        {c.count ? <Badge variant="secondary">{c.count}</Badge> : null}
                        <span className="sr-only">{s.label}</span>
                      </div>
                      <p className="text-sm text-muted-foreground">{c.detail}</p>
                    </div>
                    {c.status !== "ok" && c.fixHref ? (
                      <Button variant="outline" size="sm" nativeButton={false} render={<Link to={c.fixHref} />}>
                        Fix
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </SettingsCard>
            </TabsContent>
            <TabsContent value="feed">{health.data ? <ProductFeedCard url={health.data.productFeed.url} /> : null}</TabsContent>
            <TabsContent value="hidden">{health.data?.noindexed ? <KeptOutCard data={health.data.noindexed} /> : null}</TabsContent>
            <TabsContent value="links">
              <BrokenLinksCard />
            </TabsContent>
          </Tabs>
        </>
      )}
    </SettingsPageFrame>
  );
}
