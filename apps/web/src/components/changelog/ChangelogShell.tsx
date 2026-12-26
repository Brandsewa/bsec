import type { ReactNode } from "react";
import Link from "next/link";
import { CHANGELOG_AREA_NAMES, CHANGELOG_LABEL_NAMES, parseChangelogBody, type ChangelogEntry } from "@bs/contracts";
import type { ChangelogFilter } from "@bs/domain";

/**
 * The public changelog (ADR-076): documentation style, entries in the main column and navigation on the right (above the
 * entries, folded away, on phones). Server rendered: search and filters are plain links and a GET form, no client script.
 */

export const changelogDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

const monthName = (key: string) => new Date(`${key}-15T12:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export interface ChangelogFacets {
  months: string[];
  labels: ChangelogEntry["label"][];
  areas: ChangelogEntry["area"][];
}

function NavGroup({ title, items, active }: { title: string; active: string | undefined; items: Array<{ key: string; name: string; href: string }> }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
      <ul className="space-y-0.5">
        {items.map((i) => (
          <li key={i.key}>
            <Link href={i.href} aria-current={active === i.key ? "page" : undefined} className={`block rounded-md px-2 py-1 text-sm hover:bg-muted ${active === i.key ? "bg-muted font-medium text-foreground" : "text-muted-foreground"}`}>
              {i.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Admin base URL for public "Try it in your dashboard" links. */
export function changelogAdminBaseUrl(): string {
  const platformDomain = process.env.PLATFORM_DOMAIN?.trim() || "bcom.si";
  const isLocal = platformDomain.includes("localhost") || platformDomain.includes("127.0.0.1");
  const protocol = isLocal ? "http" : "https";
  const adminHost = process.env.ADMIN_HOST?.trim() || (isLocal ? "localhost:5180" : `admin.${platformDomain}`);
  return `${protocol}://${adminHost.replace(/\/$/, "")}`;
}

export function TryItLink({ tryPath }: { tryPath: string | null | undefined }) {
  if (!tryPath) return null;
  const href = tryPath.startsWith("/") ? `${changelogAdminBaseUrl()}${tryPath}` : null;
  if (!href) return null;
  return (
    <a href={href} className="inline-flex items-center text-sm font-medium text-foreground underline underline-offset-2 hover:opacity-80">
      Try it in your dashboard
    </a>
  );
}

function buildFilterHref(filter: ChangelogFilter, key: "month" | "label" | "area", value: string): string {
  const p = new URLSearchParams();
  if (filter.q) p.set("q", filter.q);
  for (const k of ["month", "label", "area"] as const) {
    if (k === key) {
      if (filter[k] !== value) p.set(k, value);
    } else if (filter[k]) {
      p.set(k, String(filter[k]));
    }
  }
  const qs = p.toString();
  return qs ? `/changelog?${qs}` : "/changelog";
}

function SideNav({ facets, filter }: { facets: ChangelogFacets; filter: ChangelogFilter }) {
  const hasFilters = Boolean(filter.q || filter.month || filter.label || filter.area);
  return (
    <nav aria-label="Browse updates" className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <Link href="/changelog" className="block text-sm font-medium text-foreground underline-offset-2 hover:underline">All updates</Link>
        {hasFilters ? <Link href="/changelog" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">Clear filters</Link> : null}
      </div>
      <NavGroup title="Months" active={filter.month} items={facets.months.map((m) => ({ key: m, name: monthName(m), href: buildFilterHref(filter, "month", m) }))} />
      <NavGroup title="Labels" active={filter.label} items={facets.labels.map((l) => ({ key: l, name: CHANGELOG_LABEL_NAMES[l], href: buildFilterHref(filter, "label", l) }))} />
      <NavGroup title="Areas" active={filter.area} items={facets.areas.map((a) => ({ key: a, name: CHANGELOG_AREA_NAMES[a], href: buildFilterHref(filter, "area", a) }))} />
    </nav>
  );
}

export function ChangelogShell({ facets, filter, children }: { facets: ChangelogFacets; filter: ChangelogFilter; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <Link href="/changelog" className="text-lg font-semibold text-foreground">What&apos;s new in BCOM</Link>
        <search>
          <form action="/changelog" method="get" className="flex gap-2">
            {filter.month ? <input type="hidden" name="month" value={filter.month} /> : null}
            {filter.label ? <input type="hidden" name="label" value={filter.label} /> : null}
            {filter.area ? <input type="hidden" name="area" value={filter.area} /> : null}
            <label htmlFor="changelog-q" className="sr-only">Search updates</label>
            <input id="changelog-q" type="search" name="q" defaultValue={filter.q ?? ""} placeholder="Search updates" enterKeyHint="search" className="h-10 w-48 rounded-md border border-border bg-background px-3 text-base text-foreground sm:w-64" />
            <button type="submit" className="h-10 rounded-md border border-border px-3 text-sm font-medium text-foreground">Search</button>
          </form>
        </search>
      </header>
      <div className="grid gap-8 pt-6 lg:grid-cols-[minmax(0,1fr)_14rem]">
        <main id="main" className="min-w-0 lg:order-first">{children}</main>
        <aside className="order-first lg:order-last">
          <details className="rounded-md border border-border p-3 lg:hidden">
            <summary className="cursor-pointer text-sm font-medium text-foreground">Browse by month, label or area</summary>
            <div className="pt-3"><SideNav facets={facets} filter={filter} /></div>
          </details>
          <div className="hidden lg:block"><SideNav facets={facets} filter={filter} /></div>
        </aside>
      </div>
    </div>
  );
}

export function EntryMeta({ entry }: { entry: ChangelogEntry }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span className="rounded-full border border-border px-2 py-0.5 font-medium text-foreground">{CHANGELOG_LABEL_NAMES[entry.label]}</span>
      <span>{CHANGELOG_AREA_NAMES[entry.area]}</span>
      {entry.publishedAt ? <time dateTime={entry.publishedAt}>{changelogDate(entry.publishedAt)}</time> : null}
    </p>
  );
}

/** The picture and the structured body. Only text is ever rendered. */
export function EntryBody({ entry }: { entry: ChangelogEntry }) {
  return (
    <div className="space-y-3 text-base leading-relaxed text-foreground">
      {/* eslint-disable-next-line @next/next/no-img-element -- media is served as stored, no optimiser on this site */}
      {entry.imageUrl ? <img src={entry.imageUrl} alt={entry.imageAlt ?? ""} loading="lazy" className="h-auto max-w-full rounded-lg border border-border" /> : null}
      {parseChangelogBody(entry.body).map((block, i) =>
        block.type === "heading" ? (
          <h2 key={i} className="pt-2 text-lg font-semibold">{block.text}</h2>
        ) : block.type === "list" ? (
          <ul key={i} className="list-disc space-y-1 ps-5">{block.items.map((item, j) => <li key={j}>{item}</li>)}</ul>
        ) : (
          <p key={i}>{block.text}</p>
        ),
      )}
    </div>
  );
}
