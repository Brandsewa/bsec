import { hasPermission, type StorePermission } from "@bs/auth/permissions";
/**
 * The Merchant Dashboard's pages and actions: one registry for the sidebar, the command palette, the keyboard shortcuts
 * and their help, so they cannot drift apart. Everything here only navigates or opens a form.
 */
import {
  BadgePercent,
  Banknote,
  BarChart3,
  Building2,
  IndianRupee,
  ReceiptText,
  Clock,
  FileText,
  FolderTree,
  Heart,
  Home,
  Images,
  Inbox,
  Layers,
  MailPlus,
  MapPin,
  Menu,
  MessageSquareQuote,
  Newspaper,
  Package,
  Palette,
  Plus,
  Puzzle,
  Receipt,
  RotateCcw,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Slice,
  Tag,
  Users,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import type { ShortcutCommand } from "@bs/ui/command";
import { visibleSettingsGroups } from "../components/settings/settings-nav.ts";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Permission the store role must hold to see the item; omitted means everyone signed in. */
  perm?: string;
  /** Second key of the "G then x" shortcut. */
  key?: string;
  keywords?: string;
}
export interface NavSection {
  label?: string;
  icon?: LucideIcon;
  items: NavItem[];
}

export const NAV: readonly NavSection[] = [
  {
    items: [
      { label: "Home", href: "/", icon: Home, key: "h", keywords: "dashboard overview" },
      { label: "Analytics", href: "/analytics", icon: BarChart3, perm: "analytics.read", key: "a", keywords: "sales traffic stats" },
    ],
  },
  {
    label: "Orders",
    icon: ShoppingBag,
    items: [
      { label: "All orders", href: "/orders", icon: ShoppingBag, perm: "orders.read", key: "o" },
      { label: "Pre-orders", href: "/preorders", icon: Clock, perm: "orders.read" },
      { label: "Quotes", href: "/quotes", icon: MessageSquareQuote, perm: "orders.read" },
      { label: "Abandoned checkouts", href: "/abandoned-checkouts", icon: ShoppingCart, perm: "orders.read", keywords: "carts recovery" },
      { label: "Returns", href: "/returns", icon: RotateCcw, perm: "orders.read", key: "r", keywords: "refunds exchanges" },
      { label: "Refunds", href: "/refunds", icon: Banknote, perm: "orders.read", keywords: "money back payout log" },
    ],
  },
  {
    label: "B2B",
    icon: Building2,
    items: [
      { label: "B2B orders", href: "/b2b/orders", icon: ReceiptText, perm: "orders.read", keywords: "purchase sales order trade wholesale" },
      { label: "Companies", href: "/b2b/companies", icon: Building2, perm: "customers.read", keywords: "trade buyers dealers distributors" },
      { label: "Price lists", href: "/b2b/price-lists", icon: IndianRupee, perm: "products.read", keywords: "wholesale pricing distributor retailer reseller" },
    ],
  },
  {
    label: "Catalog",
    icon: Package,
    items: [
      { label: "Products", href: "/products", icon: Package, perm: "products.read", key: "p" },
      { label: "Categories", href: "/categories", icon: FolderTree, perm: "products.read" },
      { label: "Collections", href: "/collections", icon: Layers, perm: "products.read", key: "l" },
      { label: "Brands", href: "/brands", icon: Tag, perm: "products.read" },
      { label: "Locations", href: "/locations", icon: MapPin, perm: "products.read", keywords: "warehouses stores" },
      { label: "Inventory", href: "/inventory", icon: Warehouse, perm: "products.read", key: "i", keywords: "stock" },
      { label: "Reviews", href: "/reviews", icon: MessageSquareQuote, perm: "products.read", keywords: "ratings" },
    ],
  },
  {
    label: "Sell",
    icon: Users,
    items: [
      { label: "Customers", href: "/customers", icon: Users, perm: "customers.read", key: "c", keywords: "buyers" },
      { label: "Segments", href: "/segments", icon: Slice, perm: "leads.read" },
      { label: "Saved products", href: "/saved-products", icon: Heart, perm: "customers.read", keywords: "wishlist favourites popular" },
      { label: "Discounts", href: "/discounts", icon: BadgePercent, perm: "discounts.read", key: "d", keywords: "coupons offers promo" },
      { label: "Leads", href: "/leads", icon: MailPlus, perm: "leads.read", keywords: "subscribers newsletter" },
      { label: "Form submissions", href: "/form-submissions", icon: Inbox, perm: "leads.read", keywords: "contact enquiries" },
      { label: "Forms", href: "/forms", icon: Inbox, perm: "leads.read", keywords: "contact newsletter signup lead popup" },
    ],
  },
  {
    label: "Finance",
    icon: Banknote,
    items: [
      { label: "Overview", href: "/finance", icon: Banknote, perm: "finance.read", key: "f", keywords: "finance money" },
      { label: "Expenses", href: "/finance/expenses", icon: Receipt, perm: "finance.read", keywords: "finance costs" },
      { label: "Reports", href: "/finance/reports", icon: BarChart3, perm: "finance.read", keywords: "finance gst export" },
    ],
  },
  {
    label: "Online Store",
    icon: Palette,
    items: [
      { label: "Themes", href: "/online-store/theme-library", icon: Palette, perm: "theme.publish", key: "t", keywords: "design editor" },
      { label: "Pages", href: "/online-store/pages", icon: FileText, perm: "content.write", key: "w" },
      { label: "Blog", href: "/online-store/blog", icon: Newspaper, perm: "content.write", keywords: "posts articles" },
      { label: "Media", href: "/online-store/media", icon: Images, perm: "content.write", key: "m", keywords: "images files uploads" },
      { label: "Navigation", href: "/online-store/menus", icon: Menu, perm: "content.write", keywords: "menus header footer" },
    ],
  },
  {
    // Apps home, plus any app the store pinned (added in StoreShell).
    label: "Apps",
    icon: Puzzle,
    items: [{ label: "Apps", href: "/apps", icon: Puzzle, perm: "apps.manage" }],
  },
  {
    // One entry: the Settings workspace has its own section navigation.
    label: "Settings",
    items: [{ label: "Settings", href: "/settings", icon: Settings, perm: "settings.read", key: "s" }],
  },
];

const SETTINGS_KEYWORDS: Record<string, string> = {
  "store-details": "address gstin contact currency",
  branding: "logo colours fonts favicon",
  storefront: "coming soon password maintenance live",
  domains: "dns custom domain",
  redirects: "301 old url",
  seo: "search engines sitemap",
  checkout: "fields guest recovery",
  payments: "cod razorpay stripe paypal gateway",
  shipping: "delivery rates zones free shipping",
  taxes: "gst tax hsn",
  users: "team staff invite members roles",
  "plan-and-billing": "subscription invoice upgrade",
  policies: "terms privacy refund",
};

/**
 * The permission a pasted or bookmarked page needs, from the same entries the sidebar uses. Settings has its own
 * per-section check, and sub-pages of Apps belong to individual apps, so neither is decided here.
 */
export function pagePermission(pathname: string): StorePermission | undefined {
  const match = NAV.flatMap((s) => s.items)
    .filter((i) => i.href !== "/" && i.href !== "/settings")
    .filter((i) => pathname === i.href || (i.href !== "/apps" && pathname.startsWith(`${i.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match?.perm as StorePermission | undefined;
}

export interface Command extends ShortcutCommand {
  icon?: LucideIcon;
  /** Route to open; `search` becomes the query string. */
  to?: string;
  search?: Record<string, string>;
  run?: () => void;
}

/** permission = the one the domain service asserts for the create (never only hide in the UI; the server checks). */
const CREATE: readonly { id: string; title: string; to: string; param?: boolean; perm: string; key?: string; keywords?: string }[] = [
  { id: "order", title: "Create order", to: "/orders/new", perm: "orders.write", key: "o", keywords: "new draft" },
  { id: "customer", title: "Create customer", to: "/customers", param: true, perm: "customers.write", key: "c", keywords: "new add" },
  { id: "product", title: "Create product", to: "/products/new", perm: "products.write", key: "p", keywords: "new add" },
  { id: "discount", title: "Create discount", to: "/discounts/new", perm: "discounts.write", key: "d", keywords: "new coupon" },
  { id: "collection", title: "Create collection", to: "/collections/new", perm: "products.write", key: "l", keywords: "new" },
  { id: "category", title: "Create category", to: "/categories/new", perm: "products.write", key: "g", keywords: "new" },
  { id: "segment", title: "Create segment", to: "/segments/new", perm: "customers.write", key: "s", keywords: "new" },
  { id: "expense", title: "Add expense", to: "/finance/expenses", param: true, perm: "finance.write", key: "e", keywords: "new create" },
  { id: "post", title: "Write blog post", to: "/online-store/blog/new", perm: "content.write", key: "b", keywords: "new create article" },
  { id: "page", title: "Create page", to: "/online-store/pages", param: true, perm: "content.write", key: "w", keywords: "new add" },
  { id: "brand", title: "Create brand", to: "/brands", param: true, perm: "products.write", keywords: "new add" },
  { id: "location", title: "Create location", to: "/locations/new", perm: "products.write", keywords: "new warehouse" },
  { id: "review", title: "Add review", to: "/reviews", param: true, perm: "products.write", keywords: "new create" },
  { id: "redirect", title: "Add redirect", to: "/settings/redirects", param: true, perm: "content.write", keywords: "new create" },
  { id: "invite", title: "Invite team member", to: "/settings/users", param: true, perm: "staff.manage", keywords: "staff add user" },
];

export interface PinnedApp {
  key: string;
  name: string;
  href: string;
}

/**
 * Create and Go to commands this member may use. A read-only store has its write permissions removed server side, so its
 * create actions disappear here too.
 */
export function buildCommands(permissions: readonly string[], pinned: readonly PinnedApp[] = [], country = "IN"): Command[] {
  const can = (perm?: string) => !perm || hasPermission(permissions, perm as StorePermission);
  const create = CREATE.filter((c) => can(c.perm)).map(
    (c): Command => ({
      id: `create:${c.id}`,
      title: c.title,
      group: "Create",
      icon: Plus,
      to: c.to,
      ...(c.keywords ? { keywords: c.keywords } : {}),
      ...(c.param ? { search: { create: "1" } } : {}),
      ...(c.key ? { shortcut: ["c", c.key] as const } : {}),
    }),
  );
  const pages = NAV.flatMap((section) => section.items)
    .filter((i) => i.href !== "/settings" && can(i.perm))
    .map(
      (i): Command => ({
        id: `go:${i.href}`,
        title: i.label === "Overview" ? "Finance overview" : i.label,
        group: "Go to",
        icon: i.icon,
        to: i.href,
        ...(i.keywords ? { keywords: i.keywords } : {}),
        ...(i.key ? { shortcut: ["g", i.key] as const } : {}),
      }),
    );
  const apps = pinned.map((a): Command => ({ id: `app:${a.key}`, title: a.name, group: "Go to", icon: Puzzle, to: a.href, keywords: "app" }));
  const settings = visibleSettingsGroups(permissions, country)
    .flatMap((g) => g.items)
    .map(
      (i): Command => ({
        id: `settings:${i.id}`,
        title: i.id === "overview" ? "Settings" : i.label,
        group: "Settings",
        icon: Settings,
        to: i.href,
        keywords: `settings ${i.description ?? ""} ${SETTINGS_KEYWORDS[i.id] ?? ""}`,
        ...(i.id === "overview" ? { shortcut: ["g", "s"] as const } : {}),
      }),
    );
  return [...create, ...pages, ...apps, ...settings];
}
