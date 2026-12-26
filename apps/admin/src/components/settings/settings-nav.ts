import { Building2, Bot, BellRing, Download, CornerDownRight, SearchCheck, Mail, CreditCard, Globe, Heart,
  ListPlus, Plug, Puzzle, DoorClosed, FileCheck, HardDrive, History, Landmark, LayoutDashboard, LifeBuoy, Receipt, RotateCcw, ShoppingBag, ShoppingCart, Sparkles, Store, Truck, UserCheck, UserCog } from "lucide-react";
import type { ComponentType } from "react";
import { hasPermission, type StorePermission } from "@bs/auth/permissions";

export interface SettingsNavItem {
  id: string;
  label: string;
  /** Route path of the section. */
  href: string;
  description?: string;
  icon: ComponentType<{ className?: string }>;
  /** Permission the store role must hold to see the section; omitted means everyone signed in. */
  perm?: string;
  /** Asked only from stores in India. */
  india?: boolean;
}

export interface SettingsNavGroup {
  id: string;
  label: string;
  items: readonly SettingsNavItem[];
}

/**
 * The sections of the Settings workspace in display order, grouped per the rebuild plan
 * (docs/SETTINGS-REBUILD-PLAN.md §2; builder prompt §B). Permissions stay per-item on the existing
 * model (one narrow permission per section, ADR-058).
 */
export const SETTINGS_NAV_GROUPS: readonly SettingsNavGroup[] = [
  {
    id: "overview",
    label: "Overview",
    items: [
      { id: "overview", label: "Overview", href: "/settings", description: "Store status and setup", icon: LayoutDashboard, perm: "settings.read" },
    ],
  },
  {
    id: "store",
    label: "Store",
    items: [
      { id: "store-details", label: "Store details", href: "/settings/store-details", description: "Name, contact, address", icon: Store, perm: "settings.write" },
      { id: "business-details", india: true, label: "GSTIN and FSSAI", href: "/settings/business-details", description: "Business registration details (India)", icon: FileCheck, perm: "settings.write" },
      { id: "branding", label: "Branding", href: "/settings/branding", description: "Logo, colours, fonts", icon: Sparkles, perm: "branding.manage" },
      { id: "storefront", label: "Storefront", href: "/settings/storefront", description: "Go live, coming soon, password", icon: Store, perm: "storefront.manage" },
      { id: "domains", label: "Domains", href: "/settings/domains", description: "Custom domains and DNS", icon: Globe, perm: "domains.manage" },
      { id: "redirects", label: "Redirects", href: "/settings/redirects", description: "Keep old addresses working", icon: CornerDownRight, perm: "content.write" },
      { id: "connections", label: "Connections", href: "/settings/connections", description: "Google, Meta, Search Console", icon: Plug, perm: "privacy.manage" },
      { id: "seo", label: "SEO health", href: "/settings/seo", description: "What search engines and AI can see", icon: SearchCheck, perm: "settings.read" },
      // Only the owner can close; the page says so to anyone else who opens it.
      { id: "close-store", label: "Close store", href: "/settings/close-store", description: "Stop selling and keep your data for 90 days", icon: DoorClosed, perm: "settings.write" },
    ],
  },
  {
    id: "selling",
    label: "Selling",
    items: [
      { id: "checkout", label: "Checkout", href: "/settings/checkout", description: "Fields, account options, recovery", icon: ShoppingCart, perm: "checkout.manage" },
      { id: "b2b", label: "B2B", href: "/settings/b2b", description: "Trade ordering and payment terms", icon: Building2, perm: "checkout.manage" },
      { id: "customer-accounts", label: "Customer accounts", href: "/settings/customer-accounts", description: "Sign-in methods, returns, portal", icon: UserCheck, perm: "checkout.manage" },
      { id: "wishlist", label: "Wishlist", href: "/settings/wishlist", description: "Saved products, alerts, sharing", icon: Heart, perm: "settings.write" },
      { id: "digital", label: "Digital products", href: "/settings/digital", description: "Downloads, access, consent", icon: Download, perm: "settings.write" },
      { id: "payments", label: "Payments", href: "/settings/payments", description: "COD and online gateways", icon: CreditCard, perm: "payments.manage" },
      { id: "apps", label: "Apps", href: "/settings/apps", description: "Install features for your store", icon: Puzzle, perm: "apps.manage" },
      { id: "ai-access", label: "AI access", href: "/settings/ai-access", description: "Connect Claude and set what it can do", icon: Bot, perm: "ai.manage" },
      { id: "markets", label: "Markets", href: "/settings/markets", description: "Regional pricing, currencies, and countries", icon: Globe, perm: "markets.manage" },
      { id: "shipping", label: "Shipping", href: "/settings/shipping", description: "Zones, rates, free delivery", icon: Truck, perm: "shipping.manage" },
      { id: "taxes", label: "Taxes", href: "/settings/taxes", description: "GST and place of supply", icon: Landmark, perm: "taxes.read" },
    ],
  },
  {
    id: "operations",
    label: "Operations",
    items: [
      { id: "orders", label: "Orders", href: "/settings/orders", description: "Numbering, processing, recovery", icon: ShoppingBag, perm: "orders.settings.manage" },
      { id: "returns", label: "Returns", href: "/settings/returns", description: "Returns and exchanges", icon: RotateCcw, perm: "returns.manage" },
      { id: "notifications", label: "Notifications", href: "/settings/notifications", description: "Customer & staff emails", icon: LifeBuoy, perm: "notifications.manage" },
      { id: "notification-alerts", label: "Team alerts", href: "/settings/notification-alerts", description: "Order and billing alerts", icon: BellRing, perm: "notifications.manage" },
      { id: "email-branding", label: "Email branding", href: "/settings/email-branding", description: "Logo, colours, footer", icon: Mail, perm: "notifications.manage" },
      { id: "custom-fields", label: "Custom fields", href: "/settings/custom-fields", description: "Your own product fields", icon: ListPlus, perm: "products.write" },
      { id: "storage", label: "Storage", href: "/settings/storage", description: "Media files and usage limit", icon: HardDrive, perm: "settings.read" },
    ],
  },
  {
    id: "people",
    label: "People & account",
    items: [
      { id: "users", label: "Users", href: "/settings/users", description: "Members and invitations", icon: UserCog, perm: "staff.manage" },
      { id: "plan-and-billing", label: "Plan & billing", href: "/settings/plan-and-billing", description: "Subscription, usage, invoices", icon: Receipt, perm: "billing.read" },
    ],
  },
  {
    id: "compliance",
    label: "Compliance & advanced",
    items: [
      { id: "policies", label: "Policies", href: "/settings/policies", description: "Terms, privacy, refund, shipping", icon: Store, perm: "policies.manage" },
      { id: "customer-privacy", label: "Customer privacy", href: "/settings/customer-privacy", description: "DPDP requests and cookies", icon: UserCheck, perm: "privacy.manage" },
      { id: "activity", label: "Activity", href: "/settings/activity", description: "Settings audit history", icon: History, perm: "audit.read" },
      { id: "support", label: "Support access", href: "/settings/support", description: "Platform support sessions", icon: LifeBuoy, perm: "settings.write" },
    ],
  },
];

/** Flat list in display order (mobile chooser, active-item search). */
export const SETTINGS_NAV: readonly SettingsNavItem[] = SETTINGS_NAV_GROUPS.flatMap((g) => g.items);

/**
 * The groups a role may see, omitting groups left empty after permission filtering
 * (prompt §B: "omitting empty groups after permission filtering").
 */
export function visibleSettingsGroups(permissions: readonly string[], country = "IN"): readonly SettingsNavGroup[] {
  return SETTINGS_NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => (!i.india || country.toUpperCase() === "IN") && (!i.perm || hasPermission(permissions, i.perm as StorePermission))),
  })).filter((g) => g.items.length > 0);
}

/** The section that matches the current path best (/settings must not stay lit on /settings/taxes). */
export function activeSettingsItem(items: readonly SettingsNavItem[], pathname: string): SettingsNavItem | undefined {
  let best: SettingsNavItem | undefined;
  for (const item of items) {
    const matches = pathname === item.href || (item.href !== "/settings" && pathname.startsWith(`${item.href}/`));
    if (matches && (!best || item.href.length > best.href.length)) best = item;
  }
  return best;
}

/**
 * False when the path is a settings section the role may not see. A pasted URL then gets a clear no-access state
 * instead of a page that fails to load with a generic error.
 */
export function canOpenSettingsPath(permissions: readonly string[], pathname: string): boolean {
  const item = activeSettingsItem(SETTINGS_NAV, pathname);
  if (!item?.perm) return true;
  return hasPermission(permissions, item.perm as StorePermission);
}
