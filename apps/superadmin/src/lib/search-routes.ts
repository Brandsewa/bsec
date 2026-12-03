/** Where each kind of search result opens, and which list "See all" shows. The server returns no URLs. */
import { PLATFORM_SEARCH_TYPES, type PlatformSearchResult, type PlatformSearchType } from "@bs/contracts";
import { roleCan } from "./commands.ts";
import type { PlatformRole } from "./auth.ts";

export type Hit = PlatformSearchResult["groups"][number]["items"][number];

export interface Target {
  to: string;
  search?: Record<string, string>;
}

interface SearchKind {
  label: string;
  min?: PlatformRole;
  open: (hit: Hit) => Target;
  /** The list that can search the same text; absent when there is none. */
  all?: (q: string) => Target;
}

const byQuery = (to: string, extra: Record<string, string> = {}) => (q: string): Target => ({ to, search: { ...extra, q } });
const tenant = (id: string, tab?: string): Target => ({ to: `/tenants/${encodeURIComponent(id)}`, ...(tab ? { search: { tab } } : {}) });

export const SEARCH_KINDS: Record<PlatformSearchType, SearchKind> = {
  tenant: { label: "Stores", open: (h) => tenant(h.id), all: byQuery("/tenants") },
  domain: { label: "Domains", open: (h) => (h.tenantId ? tenant(h.tenantId, "domains") : byQuery("/domains")(h.title)), all: byQuery("/domains") },
  invoice: { label: "Invoices", open: (h) => byQuery("/ledger", { tab: "invoices" })(h.title), all: byQuery("/ledger", { tab: "invoices" }) },
  support_session: { label: "Support sessions", open: (h) => byQuery("/support")(h.title), all: byQuery("/support") },
  signup: { label: "Signups", open: (h) => byQuery("/signups")(h.title), all: byQuery("/signups") },
  theme: { label: "Themes", open: (h) => ({ to: `/templates/${encodeURIComponent(h.id)}/editor` }) },
  promotion: { label: "Promotions", open: (h) => byQuery("/promotions")(h.title), all: byQuery("/promotions") },
  // Staff are listed with their email as the subtitle.
  staff: { label: "Staff", min: "platform_admin", open: (h) => byQuery("/staff")(h.subtitle ?? h.title), all: byQuery("/staff") },
};

/** The secondary actions of a store row, besides opening it. */
export const STORE_TABS = [
  ["overview", "Overview"],
  ["domains", "Domains"],
  ["billing", "Billing"],
  ["members", "Members"],
  ["audit", "Audit"],
] as const;

export const storeTarget = tenant;

const SCOPE_TYPES: Record<string, readonly PlatformSearchType[]> = {
  all: PLATFORM_SEARCH_TYPES,
  stores: ["tenant"],
  domains: ["domain"],
  billing: ["invoice", "promotion"],
  more: ["support_session", "signup", "theme", "staff"],
};

export const SEARCH_SCOPES = [
  { id: "all", label: "All" },
  { id: "stores", label: "Stores" },
  { id: "domains", label: "Domains" },
  { id: "billing", label: "Billing" },
  { id: "more", label: "More" },
];

const FIRST: readonly PlatformSearchType[] = ["tenant", "domain", "invoice", "support_session"];

/** The types to request for a scope and role, split so the common results arrive first. */
export function searchBatches(scope: string, role: PlatformRole): PlatformSearchType[][] {
  const wanted = (SCOPE_TYPES[scope] ?? []).filter((t) => roleCan(role, SEARCH_KINDS[t].min));
  return [wanted.filter((t) => FIRST.includes(t)), wanted.filter((t) => !FIRST.includes(t))].filter((b) => b.length > 0);
}
