/**
 * Super Admin pages and actions: one registry for the sidebar, the command palette, the keyboard shortcuts and their
 * help, so they cannot drift apart. Everything here only navigates or opens a form; the server checks every write.
 */
import {
  Activity,
  Bell,
  Boxes,
  Building2,
  ChartColumn,
  CreditCard,
  DatabaseBackup,
  FileSpreadsheet,
  FileText,
  Files,
  Flag,
  Gift,
  Handshake,
  Globe,
  HardDrive,
  Headphones,
  Images,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogIn,
  Mail,
  Megaphone,
  Menu,
  Palette,
  Plus,
  Puzzle,
  Receipt,
  RefreshCw,
  Settings,
  Settings2,
  ShieldCheck,
  Smartphone,
  Undo2,
  UserCheck,
  UserPlus,
  Wallet,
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

/** The website group's label; its commands read "BCOM website: Pages" in the search, where "Pages" alone says too little. */
const WEBSITE = "BCOM website";

export const NAV: readonly NavSection[] = [
  { items: [{ label: "Overview", href: "/", icon: LayoutDashboard, key: "h", keywords: "home dashboard" }] },
  {
    label: "Stores",
    items: [
      { label: "Stores", href: "/stores", icon: Building2, key: "t", keywords: "tenants merchants" },
      { label: "Domains", href: "/domains", icon: Globe, key: "d", keywords: "hostnames dns ssl" },
      { label: "Business documents", href: "/business-documents", icon: ShieldCheck, keywords: "gstin fssai compliance review certificates" },
      { label: "Marketplace sellers", href: "/marketplace-sellers", icon: Handshake, keywords: "approve sellers wholesale resellers" },
      { label: "Signups", href: "/signups", icon: UserPlus, keywords: "leads prospects funnel" },
      { label: "Support sessions", href: "/support", icon: Headphones, key: "s", keywords: "tickets access" },
    ],
  },
  {
    label: "Accounts & billing",
    items: [
      { label: "Billing summary", href: "/billing", icon: ChartColumn, keywords: "revenue income mrr money" },
      { label: "Subscriptions", href: "/billing/subscriptions", icon: RefreshCw, keywords: "plan requests trials renewals past due" },
      { label: "Invoices", href: "/billing/invoices", icon: Receipt, key: "l", keywords: "ledger transactions payments" },
      { label: "Refunds", href: "/billing/refunds", icon: Undo2, keywords: "credit note money back" },
      { label: "Plans & limits", href: "/billing/plans", icon: CreditCard, key: "p", keywords: "pricing quotas tiers sizes" },
      { label: "Promotions", href: "/billing/promotions", icon: Gift, keywords: "coupons offers codes" },
      { label: "Billing settings", href: "/billing/settings", icon: Settings2, keywords: "razorpay cashfree paypal gateway trial tax gst sac test reset" },
    ],
  },
  {
    label: "Apps & themes",
    items: [
      { label: "Apps", href: "/marketplace", icon: Puzzle, keywords: "apps marketplace" },
      { label: "Themes", href: "/templates", icon: Layers, keywords: "templates design" },
    ],
  },
  {
    label: WEBSITE,
    items: [
      { label: "Pages", href: "/storefront/pages", icon: Files, min: "platform_admin", keywords: "marketing storefront" },
      { label: "Blog", href: "/storefront/blog", icon: FileText, min: "platform_admin", keywords: "posts articles storefront" },
      { label: "Navigation", href: "/storefront/navigation", icon: Menu, min: "platform_admin", keywords: "menus storefront" },
      { label: "Media", href: "/storefront/media", icon: Images, min: "platform_admin", keywords: "images files storefront" },
      { label: "Changelog", href: "/changelog", icon: Megaphone, min: "platform_admin", keywords: "release notes updates what's new" },
      { label: "Website settings", href: "/storefront/settings", icon: Settings, min: "platform_admin", keywords: "search privacy visibility storefront" },
    ],
  },
  {
    label: "Integrations",
    items: [
      { label: "All integrations", href: "/integrations", icon: Boxes, key: "i", keywords: "providers connections" },
      { label: "Payment gateways", href: "/integrations/payments", icon: Wallet, keywords: "razorpay stripe paypal cashfree" },
      { label: "Email, SMS, WhatsApp", href: "/integrations/notifications/email", icon: Mail, keywords: "zeptomail smtp zoho channels" },
      { label: "File storage", href: "/integrations/storage", icon: HardDrive, keywords: "r2 s3" },
      { label: "Sign-in providers", href: "/integrations/auth", icon: KeyRound, keywords: "google auth" },
      { label: "Notifications", href: "/notifications", icon: Bell, keywords: "events email templates" },
    ],
  },
  {
    label: "System",
    items: [
      { label: "Health & queues", href: "/system", icon: Activity, key: "y", keywords: "jobs webhooks" },
      { label: "Backups", href: "/backups", icon: DatabaseBackup, key: "b", keywords: "restore drill" },
      { label: "Feature flags", href: "/features", icon: Flag, key: "f", keywords: "toggles" },
      { label: "Audit log", href: "/audit", icon: FileSpreadsheet, key: "a", keywords: "history activity" },
    ],
  },
  {
    label: "Settings",
    items: [
      { label: "Staff", href: "/staff", icon: UserCheck, min: "platform_admin", keywords: "team users invite" },
      { label: "Access", href: "/access", icon: ShieldCheck, min: "platform_admin", keywords: "users sessions security sign in suspend ai agents mcp" },
      { label: "Sign-in page", href: "/login-page", icon: LogIn, keywords: "login" },
      { label: "Branding", href: "/branding", icon: Palette, keywords: "logo colours" },
      { label: "Mobile apps", href: "/mobile-apps", icon: Smartphone, keywords: "android ios app icon name version release" },
    ],
  },
];

interface SubPage {
  to: string;
  title: string;
  keywords: string;
  search?: Record<string, string>;
  key?: string;
  min?: PlatformRole;
}
/** Pages and tabs without a sidebar entry. */
const SUB_PAGES: readonly SubPage[] = [
  { to: "/billing/subscriptions", search: { tab: "requests" }, title: "Plan change requests", keywords: "upgrade approve decline" },
  { to: "/billing/plans", search: { tab: "limits" }, title: "Limits by size", keywords: "quotas tiers", key: "q" },
  { to: "/billing/settings", search: { tab: "gateways" }, title: "Billing gateways", keywords: "razorpay cashfree paypal keys" },
  { to: "/billing/settings", search: { tab: "invoices" }, title: "Tax & invoice details", keywords: "gst gstin sac" },
  { to: "/billing/settings", search: { tab: "tools" }, title: "Billing test and reset", keywords: "live test plan trial reset", min: "platform_owner" },
  { to: "/integrations/notifications/sms", title: "SMS channel", keywords: "zoho" },
  { to: "/integrations/notifications/whatsapp", title: "WhatsApp channel", keywords: "zoho" },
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
  { id: "store", title: "Create store", to: "/stores/new", min: "platform_admin", key: "s" },
  { id: "theme", title: "Create theme", to: "/templates", min: "platform_admin", key: "t", param: true },
  { id: "promotion", title: "Create promotion", to: "/billing/promotions", min: "platform_owner", key: "r", param: true },
  { id: "staff", title: "Invite staff", to: "/staff", min: "platform_admin", key: "u", param: true },
  { id: "post", title: "Write website blog post", to: "/storefront/blog/new", min: "platform_admin", key: "b" },
  { id: "page", title: "Create website page", to: "/storefront/pages", min: "platform_admin", key: "w", param: true },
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
        title: section.label === WEBSITE && i.label !== "Website settings" ? `Website ${i.label.toLowerCase()}` : i.label,
        group: "Go to",
        icon: i.icon,
        to: i.href,
        ...(i.keywords ? { keywords: i.keywords } : {}),
        ...(i.key ? { shortcut: ["g", i.key] as const } : {}),
      }),
    ),
  );
  const sub = SUB_PAGES.filter((p) => roleCan(role, p.min)).map(
    (p): Command => ({
      id: `go:${p.to}${p.search?.tab ? `:${p.search.tab}` : ""}`,
      title: p.title,
      group: "Go to",
      icon: Boxes,
      to: p.to,
      keywords: p.keywords,
      ...(p.search ? { search: p.search } : {}),
      ...(p.key ? { shortcut: ["g", p.key] as const } : {}),
    }),
  );
  return [...create, ...pages, ...sub];
}
