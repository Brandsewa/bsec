/**
 * Pure permission model and cookie names (PLAN §4). No server-only imports: the admin SPA imports this module
 * (`@bs/auth/permissions`), and the staff/customer/platform auth modules pull pg and drizzle into the bundle.
 * M1 adds two Better Auth instances from one package: staff (global users + memberships)
 * and customer (per-store, cookie __Host-cust scoped to the store host).
 */
export const STAFF_COOKIE_PREFIX = "bs-staff";
export const CUSTOMER_COOKIE = "__Host-cust";
export const PLATFORM_COOKIE_PREFIX = "bs-platform";

export const STORE_PERMISSIONS = [
  "products.read",
  "products.write",
  "orders.read",
  "orders.write",
  "orders.refund",
  "orders.delete",
  "customers.read",
  "customers.write",
  "discounts.write",
  "content.write",
  "theme.publish",
  "settings.write",
  "staff.manage",
  "analytics.read",
  "exports.run",
  "finance.read",
  "finance.write",
  // Settings capability families (Phase 2, ADR-020, docs/SETTINGS-SCHEMA.md §3.2)
  "settings.read",
  "settings.manage",
  "branding.manage",
  "storefront.manage",
  "checkout.manage",
  "payments.manage",
  "shipping.manage",
  "taxes.manage",
  "orders.settings.manage",
  "returns.manage",
  "notifications.manage",
  "domains.manage",
  "policies.manage",
  "privacy.manage",
  "audit.read",
  "markets.manage",
  "apps.manage",
  "ai.manage",
  // Role editing (ADR-058)
  "orders.cancel",
  "inventory.write",
  "discounts.read",
  "leads.read",
  "taxes.read",
  "billing.read",
] as const;
export type StorePermission = (typeof STORE_PERMISSIONS)[number];

export const PLATFORM_ROLES = ["platform_owner", "platform_admin", "platform_support"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

/** A broader permission includes these narrower ones (ADR-058). One direction only. */
export const IMPLIED_PERMISSIONS: Partial<Record<StorePermission, readonly StorePermission[]>> = {
  "products.write": ["inventory.write"],
  "discounts.write": ["discounts.read"],
  "customers.read": ["leads.read"],
  "taxes.manage": ["taxes.read"],
};

export const STORE_ROLE_NAMES = ["store_owner", "store_admin", "store_finance", "store_staff", "store_marketer", "store_developer"] as const;
export type StoreRoleName = (typeof STORE_ROLE_NAMES)[number];

/**
 * Default permissions of the six system roles (ADR-058, docs/STAFF-ROLES-PLAN.md). Every role but the owner is editable by the
 * store, so these are only what a new store starts with and what "reset to default" restores. A new permission needs a data
 * migration for the roles that should hold it: stored arrays are not topped up.
 */
export const SYSTEM_STORE_ROLES: Record<StoreRoleName, readonly StorePermission[]> = {
  store_owner: STORE_PERMISSIONS,
  store_admin: STORE_PERMISSIONS.filter((p) => p !== "payments.manage"),
  store_finance: ["finance.read", "finance.write", "orders.read", "orders.refund", "analytics.read", "taxes.read"],
  store_staff: ["orders.read", "orders.write", "orders.cancel", "products.read", "inventory.write", "customers.read", "customers.write", "discounts.read"],
  store_marketer: ["products.read", "discounts.write", "content.write", "analytics.read", "leads.read"],
  store_developer: [
    "products.read",
    "products.write",
    "content.write",
    "theme.publish",
    "analytics.read",
    "settings.read",
    "branding.manage",
    "storefront.manage",
    "checkout.manage",
    "shipping.manage",
    "taxes.manage",
    "domains.manage",
    "apps.manage",
  ],
};

/** Never held by anyone but the owner. */
export const OWNER_ONLY_PERMISSIONS: readonly StorePermission[] = ["payments.manage"];
/** Only the owner and admin roles may hold these. */
export const MANAGER_ONLY_PERMISSIONS: readonly StorePermission[] = ["staff.manage"];

/** Whether the role may be given the permission at all, whoever is editing. */
export function roleMayHold(roleName: string, permission: StorePermission): boolean {
  if (roleName === "store_owner") return true;
  if (OWNER_ONLY_PERMISSIONS.includes(permission)) return false;
  if (MANAGER_ONLY_PERMISSIONS.includes(permission)) return roleName === "store_admin";
  return true;
}

/** Which roles this role may edit and hand out: owners all, admins the four working roles. */
export function manageableRoleNames(actorRoles: readonly string[]): readonly StoreRoleName[] {
  if (actorRoles.includes("store_owner")) return STORE_ROLE_NAMES;
  if (actorRoles.includes("store_admin")) return ["store_finance", "store_staff", "store_marketer", "store_developer"];
  return [];
}

/**
 * Who may download Finance CSV exports (owner decision 2026-10-05, D10): the store owner and store admin
 * system roles only, on top of holding `exports.run` and `finance.read`. The finance role cannot export.
 */
export const FINANCE_EXPORT_ROLES: readonly string[] = ["store_owner", "store_admin"];

/**
 * The store owner is defined as holding every permission, whatever its stored row says. Other roles return nothing:
 * their stored array is authoritative, so unticking a permission really removes it.
 */
export function systemRoleDefinedPermissions(roleName: string): readonly StorePermission[] {
  return roleName === "store_owner" ? STORE_PERMISSIONS : [];
}

export function hasPermission(granted: readonly string[], needed: StorePermission): boolean {
  if (granted.includes(needed)) return true;
  return granted.some((g) => IMPLIED_PERMISSIONS[g as StorePermission]?.includes(needed));
}
