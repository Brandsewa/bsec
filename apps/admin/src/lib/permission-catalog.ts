import { IMPLIED_PERMISSIONS, roleMayHold, STORE_PERMISSIONS, type StorePermission } from "@bs/auth/permissions";

/**
 * Presentation of the store permissions for the role editor (ADR-058). Labels only: the server decides what may be saved.
 */
export interface PermissionItem {
  id: StorePermission;
  label: string;
  /** Moves money, deletes, exports data or changes who has access. */
  sensitive?: boolean;
}

export interface PermissionGroup {
  id: string;
  label: string;
  items: readonly PermissionItem[];
}

export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
    id: "orders",
    label: "Orders",
    items: [
      { id: "orders.read", label: "View orders, returns and refunds (includes customer details)" },
      { id: "orders.write", label: "Process orders, ship them and handle returns" },
      { id: "orders.cancel", label: "Cancel orders" },
      { id: "orders.refund", label: "Refund money", sensitive: true },
      { id: "orders.delete", label: "Delete orders permanently", sensitive: true },
    ],
  },
  {
    id: "catalog",
    label: "Catalog",
    items: [
      { id: "products.read", label: "View products and inventory" },
      { id: "products.write", label: "Add and edit products, collections and reviews" },
      { id: "inventory.write", label: "Change stock levels" },
    ],
  },
  {
    id: "customers",
    label: "Customers and marketing",
    items: [
      { id: "customers.read", label: "View customers", sensitive: true },
      { id: "customers.write", label: "Edit customers and segments" },
      { id: "leads.read", label: "View segments, leads and form submissions" },
      { id: "discounts.read", label: "View discounts and coupon codes" },
      { id: "discounts.write", label: "Create and edit discounts and coupon codes" },
    ],
  },
  {
    id: "website",
    label: "Website",
    items: [
      { id: "content.write", label: "Edit pages, blog, media, menus and redirects" },
      { id: "theme.publish", label: "Publish themes and the home page" },
      { id: "branding.manage", label: "Change branding" },
      { id: "storefront.manage", label: "Change storefront visibility" },
      { id: "domains.manage", label: "Add and verify domains" },
    ],
  },
  {
    id: "setup",
    label: "Store setup",
    items: [
      { id: "settings.read", label: "View settings" },
      { id: "settings.write", label: "Edit store details and support access" },
      { id: "settings.manage", label: "Apply store feature updates" },
      { id: "checkout.manage", label: "Checkout and customer accounts" },
      { id: "shipping.manage", label: "Shipping" },
      { id: "taxes.read", label: "View taxes" },
      { id: "taxes.manage", label: "Change taxes" },
      { id: "markets.manage", label: "Markets" },
      { id: "orders.settings.manage", label: "Order settings" },
      { id: "returns.manage", label: "Return settings" },
      { id: "notifications.manage", label: "Notifications" },
      { id: "policies.manage", label: "Policies" },
      { id: "privacy.manage", label: "Customer privacy", sensitive: true },
      { id: "apps.manage", label: "Apps" },
      { id: "ai.manage", label: "AI access", sensitive: true },
      { id: "audit.read", label: "View the activity log" },
    ],
  },
  {
    id: "finance",
    label: "Finance",
    items: [
      { id: "finance.read", label: "View the books", sensitive: true },
      { id: "finance.write", label: "Edit the books", sensitive: true },
    ],
  },
  {
    id: "admin",
    label: "Reports, billing and access",
    items: [
      { id: "analytics.read", label: "View analytics" },
      { id: "exports.run", label: "Download data exports", sensitive: true },
      { id: "billing.read", label: "View plan and billing" },
      { id: "staff.manage", label: "Invite people and manage roles", sensitive: true },
      { id: "payments.manage", label: "Payment providers (owner only)", sensitive: true },
    ],
  },
];

/** Left out of "Select all": money, access and anything the owner keeps. */
const NOT_IN_SELECT_ALL: readonly StorePermission[] = ["finance.read", "finance.write", "payments.manage", "staff.manage"];

/** The ticked permission that already includes this one, if any (so its box shows ticked and locked). */
export function includedBy(permission: StorePermission, selected: ReadonlySet<string>): StorePermission | undefined {
  return STORE_PERMISSIONS.find((p) => selected.has(p) && IMPLIED_PERMISSIONS[p]?.includes(permission));
}

/** Whether the signed-in person may tick or untick this permission on this role. */
export function canToggle(roleName: string, permission: StorePermission, mine: ReadonlySet<string>): boolean {
  if (!roleMayHold(roleName, permission)) return false;
  return mine.has(permission) || STORE_PERMISSIONS.some((p) => mine.has(p) && IMPLIED_PERMISSIONS[p]?.includes(permission));
}

/** "Select all" for a role: everything the person may give, except finance and owner-level access. */
export function selectAll(roleName: string, selected: ReadonlySet<string>, mine: ReadonlySet<string>, within: readonly PermissionItem[] = PERMISSION_GROUPS.flatMap((g) => g.items)): Set<string> {
  const next = new Set(selected);
  for (const { id } of within) if (!NOT_IN_SELECT_ALL.includes(id) && canToggle(roleName, id, mine)) next.add(id);
  return next;
}

export function clearAll(roleName: string, selected: ReadonlySet<string>, mine: ReadonlySet<string>, within: readonly PermissionItem[] = PERMISSION_GROUPS.flatMap((g) => g.items)): Set<string> {
  const next = new Set(selected);
  for (const { id } of within) if (canToggle(roleName, id, mine)) next.delete(id);
  return next;
}
