/**
 * Super Admin pages and actions: one registry for the sidebar, the command palette, the keyboard shortcuts and their
 * help, so they cannot drift apart. Everything here only navigates or opens a form; the server checks every write.
 */
import {
  Activity,
  Bell,
  Boxes,
  Building2,
  CreditCard,
  DatabaseBackup,
  FileSpreadsheet,
  FileText,
  Files,
  Flag,
  Gift,
  RotateCcw,
  Undo2,
  FlaskConical,
  Globe,
  Headphones,
  Images,
  Layers,
  LayoutDashboard,
  LogIn,
  Menu,
  Palette,
  Plus,
  Puzzle,
  Receipt,
  Settings,
  Sliders,
  Smartphone,
  UserCheck,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { ShortcutCommand } from "@bs/ui/command";
import type { PlatformRole } from "./auth.ts";

const RANK: Record<PlatformRole, number> = { platform_support: 1, platform_admin: 2, platform_owner: 3 };
export const roleCan = (role: PlatformRole, min: PlatformRole = "platform_support") => RANK[role] >= RANK[min];

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Lowest role that sees the item; the server refuses the same roles. */
  min?: PlatformRole;
  /** Second key of the "G then x" shortcut. */
  key?: string;
  keywords?: string;
}
export interface NavSection {
  label?: string;
  items: NavItem[];
}

export const NAV: readonly NavSection[] = [
  { items: [{ label: "Overview", href: "/", icon: LayoutDashboard, key: "h", keywords: "home dashboard" }] },
  {
    label: "Commerce & Stores",
    items: [
      { label: "Tenants", href: "/tenants", icon: Building2, key: "t", keywords: "stores merchants" },
      { label: "Domains", href: "/domains", icon: Globe, key: "d", keywords: "hostnames dns ssl" },
      { label: "Plans", href: "/plans", icon: CreditCard, key: "p", keywords: "pricing subscriptions" },
      { label: "Invoices & transactions", href: "/ledger", icon: Receipt, key: "l", keywords: "ledger billing payments" },
      { label: "Promotions", href: "/promotions", icon: Gift, keywords: "coupons offers codes" },
      { label: "Refunds", href: "/refunds", icon: Undo2, keywords: "refund credit note money back" },
      { label: "Billing test", href: "/billing-test", icon: FlaskConical, keywords: "live test plan razorpay cashfree" },
      { label: "Reset billing", href: "/billing-reset", icon: RotateCcw, keywords: "trial reset subscriptions fresh start" },
      { label: "Marketplace", href: "/marketplace", icon: Puzzle, keywords: "apps" },
      { label: "Signups Funnel", href: "/signups", icon: Users, keywords: "leads prospects" },
      { label: "Themes", href: "/templates", icon: Layers, keywords: "templates design" },
    ],
  },
  {
    label: "Storefront",
    items: [
      { label: "Pages", href: "/storefront/pages", icon: Files, min: "platform_admin", keywords: "website marketing" },
      { label: "Blogs", href: "/storefront/blog", icon: FileText, min: "platform_admin", keywords: "posts articles website" },
      { label: "Navigation", href: "/storefront/navigation", icon: Menu, min: "platform_admin", keywords: "menus website" },
      { label: "Media", href: "/storefront/media", icon: Images, min: "platform_admin", keywords: "images files website" },
      { label: "Settings", href: "/storefront/settings", icon: Settings, min: "platform_admin", keywords: "website search privacy visibility" },
    ],
  },
  {
    label: "Operations & Support",
    items: [
      { label: "Support Sessions", href: "/support", icon: Headphones, key: "s", keywords: "tickets access" },
      { label: "System & Queues", href: "/system", icon: Activity, key: "y", keywords: "jobs health webhooks" },
      { label: "Backups", href: "/backups", icon: DatabaseBackup, key: "b", keywords: "restore drill" },
      { label: "Notifications", href: "/notifications", icon: Bell, keywords: "events email templates" },
      { label: "Integrations", href: "/integrations", icon: Boxes, key: "i", keywords: "providers connections" },
      { label: "Quotas & Tiers", href: "/quotas", icon: Sliders, key: "q", keywords: "limits" },
      { label: "Feature Flags", href: "/features", icon: Flag, key: "f", keywords: "toggles" },
    ],
  },
  {
    label: "Administration",
    items: [
      { label: "Platform Staff", href: "/staff", icon: UserCheck, min: "platform_admin", keywords: "team users invite" },
      { label: "Access", href: "/access", icon: ShieldCheck, min: "platform_admin", keywords: "users sessions security sign in suspend ai agents mcp" },
      { label: "Sign-in page", href: "/login-page", icon: LogIn, keywords: "login" },
      { label: "Branding", href: "/branding", icon: Palette, keywords: "logo colours" },
      { label: "Mobile apps", href: "/mobile-apps", icon: Smartphone, keywords: "android ios app icon name version release" },
      { label: "Audit Log", href: "/audit", icon: FileSpreadsheet, key: "a", keywords: "history activity" },
    ],
  },
];

/** Pages without a sidebar entry. */
const SUB_PAGES: readonly [href: string, title: string, keywords: string][] = [
  ["/integrations/notifications", "Notification channels", "email sms whatsapp"],
  ["/integrations/notifications/email", "Email channel", "zeptomail smtp"],
  ["/integrations/notifications/sms", "SMS channel", "zoho"],
  ["/integrations/notifications/whatsapp", "WhatsApp channel", "zoho"],
  ["/integrations/storage", "Storage connections", "r2 s3"],
  ["/integrations/payments", "Payment gateways", "razorpay"],
  ["/integrations/billing", "Platform billing", "razorpay stripe paypal"],
  ["/integrations/auth", "Sign-in providers", "google auth"],
];

interface CreateAction {
  id: string;
  title: string;
  to: string;
  min: PlatformRole;
  key: string;
  /** The page opens its form on `?create=1`. */
  param?: true;
}

/** Minimum roles are the ones the platform API enforces. */
const CREATE: readonly CreateAction[] = [
  { id: "store", title: "Create store", to: "/tenants/create", min: "platform_admin", key: "s" },
  { id: "theme", title: "Create theme", to: "/templates", min: "platform_admin", key: "t", param: true },
  { id: "promotion", title: "Create promotion", to: "/promotions", min: "platform_owner", key: "r", param: true },
  { id: "staff", title: "Invite staff", to: "/staff", min: "platform_admin", key: "u", param: true },
  { id: "post", title: "Create platform blog post", to: "/storefront/blog/new", min: "platform_admin", key: "b" },
  { id: "page", title: "Create platform page", to: "/storefront/pages", min: "platform_admin", key: "w", param: true },
];

export interface Command extends ShortcutCommand {
  icon: LucideIcon;
  to?: string;
  search?: Record<string, string>;
  /** Used instead of `to` for actions that are not a page. */
  run?: () => void;
}

export function navFor(role: PlatformRole): NavSection[] {
  return NAV.map((s) => ({ ...s, items: s.items.filter((i) => roleCan(role, i.min)) })).filter((s) => s.items.length > 0);
}

export function buildCommands(role: PlatformRole): Command[] {
  const create = CREATE.filter((c) => roleCan(role, c.min)).map(
    (c): Command => ({
      id: `create:${c.id}`,
      title: c.title,
      group: "Create",
      icon: Plus,
      to: c.to,
      ...(c.param ? { search: { create: "1" } } : {}),
      shortcut: ["c", c.key],
    }),
  );
  const pages = navFor(role).flatMap((section) =>
    section.items.map(
      (i): Command => ({
        id: `go:${i.href}`,
        title: section.label === "Storefront" ? `Storefront ${i.label.toLowerCase()}` : i.label,
        group: "Go to",
        icon: i.icon,
        to: i.href,
        ...(i.keywords ? { keywords: i.keywords } : {}),
        ...(i.key ? { shortcut: ["g", i.key] as const } : {}),
      }),
    ),
  );
  const sub = SUB_PAGES.map(([to, title, keywords]): Command => ({ id: `go:${to}`, title, group: "Go to", icon: Boxes, to, keywords }));
  return [...create, ...pages, ...sub];
}
