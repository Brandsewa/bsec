"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ACCOUNT_ICONS } from "./account-icons.ts";

// Inline stroke icons (24px grid), shared with the header account menu: the storefront does not carry an icon library.
const ICONS = ACCOUNT_ICONS;

const links: { href: string; label: string; icon: keyof typeof ICONS }[] = [
  { href: "/account", label: "Dashboard", icon: "dashboard" },
  { href: "/account/orders", label: "Orders", icon: "orders" },
  { href: "/account/downloads", label: "Downloads", icon: "downloads" },
  { href: "/account/returns", label: "Returns", icon: "returns" },
  { href: "/account/reviews", label: "My Reviews", icon: "reviews" },
  { href: "/wishlist", label: "Saved products", icon: "wishlist" },
  { href: "/account/addresses", label: "Address", icon: "address" },
  { href: "/account/profile", label: "Profile", icon: "profile" },
  { href: "/account/notifications", label: "Notifications", icon: "notifications" },
  { href: "/account/security", label: "Security", icon: "security" },
];

/** Sidebar on desktop, a scrolling row of pills on phones. */
export function AccountNav({ trade = false, bookings = false }: { trade?: boolean; bookings?: boolean }) {
  const pathname = usePathname();
  const active = (href: string) => (href === "/account" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  return (
    <nav aria-label="Account" className="-mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:px-0 lg:pb-0 [&::-webkit-scrollbar]:hidden">
      {[...links.slice(0, 1), ...(trade ? [{ href: "/account/trade", label: "B2B orders", icon: "orders" as const }] : []), ...(bookings ? [{ href: "/account/bookings", label: "Bookings", icon: "orders" as const }] : []), ...links.slice(1)].map((l) => (
        <Link
          key={l.href}
          href={l.href}
          data-wish-nav={l.href === "/wishlist" ? "" : undefined}
          aria-current={active(l.href) ? "page" : undefined}
          className={`group/link relative flex shrink-0 items-center gap-2 whitespace-nowrap lg:group-data-[collapsed=true]/acc:justify-center rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
            active(l.href) ? "bg-[var(--muted)] text-[var(--foreground)] lg:bg-[var(--background)] lg:shadow-sm" : "text-[var(--muted-foreground)] hover:bg-[var(--background)]/60 hover:text-[var(--foreground)]"
          }`}
        >
          <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={ICONS[l.icon]} />
          </svg>
          <span className="lg:group-data-[collapsed=true]/acc:pointer-events-none lg:group-data-[collapsed=true]/acc:absolute lg:group-data-[collapsed=true]/acc:left-full lg:group-data-[collapsed=true]/acc:z-20 lg:group-data-[collapsed=true]/acc:ml-3 lg:group-data-[collapsed=true]/acc:rounded-md lg:group-data-[collapsed=true]/acc:bg-[var(--foreground)] lg:group-data-[collapsed=true]/acc:px-2 lg:group-data-[collapsed=true]/acc:py-1 lg:group-data-[collapsed=true]/acc:text-xs lg:group-data-[collapsed=true]/acc:text-[var(--background)] lg:group-data-[collapsed=true]/acc:opacity-0 lg:group-data-[collapsed=true]/acc:group-hover/link:opacity-100 lg:group-data-[collapsed=true]/acc:group-focus-visible/link:opacity-100">
            {l.label}
          </span>
        </Link>
      ))}
    </nav>
  );
}
