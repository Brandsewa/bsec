import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { connection } from "next/server";
import { getChangelogFacets, getPublicChangelogEntry } from "@bs/domain";
import { ChangelogShell, EntryBody, EntryMeta, TryItLink } from "@/components/changelog/ChangelogShell.tsx";
import { CHANGELOG_HEADER } from "@/lib/market-constants.ts";
import { server } from "@/server/runtime.ts";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  await connection();
  // Checking before streaming begins ensures missing entries answer with a real HTTP 404.
  if ((await headers()).get(CHANGELOG_HEADER) !== "1") notFound();
  const { slug } = await params;
  const entry = await getPublicChangelogEntry(server().rt, slug);
  if (!entry) notFound();
  return { title: `${entry.title} | What's new | BCOM`, description: entry.summary, robots: { index: false, follow: false } };
}

export default async function ChangelogEntryPage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  // Only reachable through the changelog host or the platform's own site: a store has no /changelog.
  if ((await headers()).get(CHANGELOG_HEADER) !== "1") notFound();
  const { slug } = await params;
  const { rt } = server();
  const [entry, facets] = await Promise.all([getPublicChangelogEntry(rt, slug), getChangelogFacets(rt)]);
  if (!entry) notFound();
  return (
    <ChangelogShell facets={facets} filter={{}}>
      <p className="pb-4 text-sm"><Link href="/changelog" className="underline">All updates</Link></p>
      <article className="space-y-3">
        <EntryMeta entry={entry} />
        <h1 className="text-2xl font-semibold text-foreground">{entry.title}</h1>
        <p className="text-muted-foreground">{entry.summary}</p>
        <TryItLink tryPath={entry.tryPath} />
        <EntryBody entry={entry} />
      </article>
    </ChangelogShell>
  );
}
