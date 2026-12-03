/** Where each kind of search result opens, and which list "See all" shows. The server returns no URLs. */
import { ADMIN_SEARCH_PRIMARY, ADMIN_SEARCH_SECONDARY, type AdminSearchType } from "@bs/contracts";

export interface Target {
  to: string;
  search?: Record<string, string>;
}

interface SearchKind {
  label: string;
  permission: string;
  open: (id: string) => Target;
  /** The list that can search the same text; absent when there is none. */
  all?: (q: string) => Target;
}

const byQuery =
  (to: string, extra: Record<string, string> = {}) =>
  (q: string): Target => ({ to, search: { ...extra, q } });
const byId =
  (prefix: string) =>
  (id: string): Target => ({ to: `${prefix}/${encodeURIComponent(id)}` });

export const SEARCH_KINDS: Record<AdminSearchType, SearchKind> = {
  order: { label: "Orders", permission: "orders.read", open: byId("/orders"), all: byQuery("/orders") },
  customer: { label: "Customers", permission: "customers.read", open: byId("/customers"), all: byQuery("/customers") },
  product: { label: "Products", permission: "products.read", open: byId("/products"), all: byQuery("/products") },
  return: { label: "Returns", permission: "orders.read", open: byId("/returns"), all: byQuery("/returns") },
  quote: { label: "Quotes", permission: "orders.read", open: byQuery("/quotes"), all: byQuery("/quotes") },
  abandoned_checkout: { label: "Abandoned checkouts", permission: "orders.read", open: byQuery("/abandoned-checkouts"), all: byQuery("/abandoned-checkouts") },
  discount: { label: "Discounts", permission: "discounts.write", open: byId("/discounts"), all: byQuery("/discounts") },
  collection: { label: "Collections", permission: "products.read", open: byId("/collections"), all: byQuery("/collections") },
  category: { label: "Categories", permission: "products.read", open: byId("/categories"), all: byQuery("/categories") },
  brand: { label: "Brands", permission: "products.read", open: byQuery("/brands"), all: byQuery("/brands") },
  location: { label: "Locations", permission: "products.read", open: byId("/locations") },
  review: { label: "Reviews", permission: "products.read", open: byQuery("/reviews"), all: byQuery("/reviews") },
  segment: { label: "Segments", permission: "customers.read", open: byId("/segments") },
  lead: { label: "Leads", permission: "customers.read", open: byQuery("/leads"), all: byQuery("/leads") },
  form_submission: { label: "Form submissions", permission: "customers.read", open: byQuery("/form-submissions"), all: byQuery("/form-submissions") },
  page: { label: "Pages", permission: "content.write", open: byId("/online-store/editor"), all: byQuery("/online-store/pages") },
  post: { label: "Blog posts", permission: "content.write", open: byId("/online-store/blog"), all: byQuery("/online-store/blog") },
  menu: { label: "Menus", permission: "content.write", open: byId("/online-store/menus") },
  media: { label: "Media", permission: "content.write", open: (id) => ({ to: "/online-store/media", search: { selectedId: id } }), all: byQuery("/online-store/media") },
  redirect: { label: "Redirects", permission: "content.write", open: byQuery("/settings/redirects"), all: byQuery("/settings/redirects") },
  expense: { label: "Expenses", permission: "finance.read", open: byQuery("/finance/expenses", { period: "all" }), all: byQuery("/finance/expenses", { period: "all" }) },
  member: { label: "Team", permission: "staff.manage", open: () => ({ to: "/settings/users" }) },
};

export const SEARCH_SCOPES = [
  { id: "all", label: "All" },
  { id: "order", label: "Orders" },
  { id: "customer", label: "Customers" },
  { id: "product", label: "Products" },
  { id: "more", label: "More" },
] as const;

const NAMED: readonly string[] = ["order", "customer", "product"];

/** The scopes this member can use, and for one scope the types to request, split so common results arrive first. */
export function searchScopes(permissions: readonly string[]) {
  const allowed = (type: AdminSearchType) => permissions.includes(SEARCH_KINDS[type].permission);
  return SEARCH_SCOPES.filter((s) => s.id === "all" || (s.id === "more" ? [...ADMIN_SEARCH_PRIMARY, ...ADMIN_SEARCH_SECONDARY].some((t) => !NAMED.includes(t) && allowed(t)) : allowed(s.id)));
}

export function searchBatches(scope: string, permissions: readonly string[], single: boolean): AdminSearchType[][] {
  const wanted = (type: AdminSearchType) =>
    permissions.includes(SEARCH_KINDS[type].permission) && (scope === "all" || (scope === "more" ? !NAMED.includes(type) : type === scope));
  const batches = [ADMIN_SEARCH_PRIMARY.filter(wanted), ADMIN_SEARCH_SECONDARY.filter(wanted)];
  return (single ? [batches.flat()] : batches).filter((b) => b.length > 0);
}
