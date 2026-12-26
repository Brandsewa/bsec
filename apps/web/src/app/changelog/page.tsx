import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { connection } from "next/server";
import { getChangelogFacets, listPublicChangelog } from "@bs/domain";
import { ChangelogShell, EntryMeta, TryItLink } from "@/components/changelog/ChangelogShell.tsx";
import { CHANGELOG_HEADER } from "@/lib/market-constants.ts";
import { server } from "@/server/runtime.ts";

export const metadata: Metadata = {
  title: "What's new | BCOM",
  description: "Product updates for BCOM merchants.",
  // Public, but not for search engines (ADR-076). The middleware adds the matching X-Robots-Tag.
  robots: { index: false, follow: false },
};

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ChangelogPage({ searchParams }: { searchParams: Promise<Search> }) {
  await connection();
  // Only reachable through the changelog host or the platform's own site: a store has no /changelog.
  if ((await headers()).get(CHANGELOG_HEADER) !== "1") notFound();
  const sp = await searchParams;
  const filter = { q: one(sp.q), label: one(sp.label), area: one(sp.area), month: one(sp.month), page: Number(one(sp.page)) || 1 };
  const { rt } = server();
  const [list, facets] = await Promise.all([listPublicChangelog(rt, filter), getChangelogFacets(rt)]);
  const filtered = Boolean(filter.q || filter.label || filter.area || filter.month);
  const pageHref = (page: number) => {
    const p = new URLSearchParams();
    for (const key of ["q", "label", "area", "month"] as const) if (filter[key]) p.set(key, String(filter[key]));
    p.set("page", String(page));
    return `/changelog?${p.toString()}`;
  };

  return (
    <ChangelogShell facets={facets} filter={filter}>
      <h1 className="sr-only">Product updates</h1>
      {list.entries.length === 0 ? (
        <p className="text-muted-foreground">{filtered ? "No updates match. " : "No updates yet."} {filtered ? <Link href="/changelog" className="underline">Show all</Link> : null}</p>
      ) : (
        <ol className="divide-y divide-border">
          {list.entries.map((e) => (
            <li key={e.id} className="py-5 first:pt-0">
              <article className="space-y-2">
                <EntryMeta entry={e} />
                <h2 className="text-xl font-semibold text-foreground">
                  <Link href={`/changelog/${e.slug}`} className="underline-offset-2 hover:underline">{e.title}</Link>
                </h2>
                <p className="text-muted-foreground">{e.summary}</p>
                <TryItLink tryPath={e.tryPath} />
              </article>
            </li>
          ))}
        </ol>
      )}
      {list.page > 1 || list.hasMore ? (
        <nav aria-label="Pages" className="flex justify-between pt-6 text-sm">
          {list.page > 1 ? <Link href={pageHref(list.page - 1)} className="underline">Newer</Link> : <span />}
          {list.hasMore ? <Link href={pageHref(list.page + 1)} className="underline">Older</Link> : <span />}
        </nav>
      ) : null}
    </ChangelogShell>
  );
}
