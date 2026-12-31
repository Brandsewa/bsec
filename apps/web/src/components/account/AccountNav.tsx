"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ACCOUNT_ICONS } from "./account-icons.ts";

// Inline stroke icons (24px grid), shared with the header account menu: the storefront does not carry an icon library.
const ICONS = ACCOUNT_ICONS;

type Item = { href: string; label: string; icon: keyof typeof ICONS };

/** The menu in the store admin's manner: short groups under quiet headings. */
function groups(trade: boolean, bookings: boolean): Array<{ title?: string; items: Item[] }> {
  return [
    { items: [{ href: "/account", label: "Dashboard", icon: "dashboard" }] },
    {
      title: "Shopping",
      items: [
        { href: "/account/orders", label: "Orders", icon: "orders" },
        { href: "/account/returns", label: "Returns", icon: "returns" },
        ...(bookings ? [{ href: "/account/bookings", label: "Bookings", icon: "bookings" } as const] : []),
        { href: "/account/downloads", label: "Downloads", icon: "downloads" },
        { href: "/wishlist", label: "Saved products", icon: "wishlist" },
        { href: "/account/reviews", label: "My Reviews", icon: "reviews" },
      ],
    },
    ...(trade ? [{ title: "Business", items: [{ href: "/account/trade", label: "B2B orders", icon: "business" } as const] }] : []),
    {
      title: "Account",
      items: [
        { href: "/account/addresses", label: "Address", icon: "address" },
        { href: "/account/profile", label: "Profile", icon: "profile" },
        { href: "/account/notifications", label: "Notifications", icon: "notifications" },
        { href: "/account/security", label: "Security", icon: "security" },
      ],
    },
  ];
}

/** Sidebar on desktop, a scrolling row of pills on phones. */
export function AccountNav({ trade = false, bookings = false }: { trade?: boolean; bookings?: boolean }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  // Phones show the menu as a row that swipes: keep the open page in view, without moving the page itself.
  useEffect(() => {
    const row = nav.current;
    const current = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && current && row.scrollWidth > row.clientWidth) row.scrollLeft = current.offsetLeft - (row.clientWidth - current.offsetWidth) / 2;
  }, [pathname]);
  const active = (href: string) => (href === "/account" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  return (
    <nav ref={nav} aria-label="Account" className="relative -mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:px-0 lg:pb-0 [&::-webkit-scrollbar]:hidden">
      {groups(trade, bookings).map((g) => (
        <React.Fragment key={g.title ?? "top"}>
          {g.title ? (
            <p className="hidden px-2.5 pt-3 pb-1 text-[11px] font-semibold text-[var(--foreground)]/70 lg:block lg:group-data-[collapsed=true]/acc:sr-only">{g.title}</p>
          ) : null}
          {g.items.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          data-wish-nav={l.href === "/wishlist" ? "" : undefined}
          aria-current={active(l.href) ? "page" : undefined}
          className={`group/link relative flex shrink-0 items-center gap-2 whitespace-nowrap max-lg:h-8 max-lg:gap-1.5 max-lg:px-2.5 max-lg:py-0 max-lg:text-[12.5px] max-lg:border max-lg:border-[var(--border)] max-lg:font-medium lg:group-data-[collapsed=true]/acc:justify-center rounded-md px-2.5 py-1.5 text-[13px] transition-colors ${
            active(l.href) ? "bg-[var(--muted)] font-semibold text-[var(--foreground)] max-lg:border-[var(--foreground)] max-lg:bg-[var(--foreground)] max-lg:text-white" : "text-[var(--foreground)] max-lg:bg-white lg:hover:bg-[var(--muted)]/60"
          }`}
        >
          <svg aria-hidden viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d={ICONS[l.icon]} />
          </svg>
          <span className="lg:group-data-[collapsed=true]/acc:pointer-events-none lg:group-data-[collapsed=true]/acc:absolute lg:group-data-[collapsed=true]/acc:left-full lg:group-data-[collapsed=true]/acc:z-20 lg:group-data-[collapsed=true]/acc:ml-3 lg:group-data-[collapsed=true]/acc:rounded-md lg:group-data-[collapsed=true]/acc:bg-[var(--foreground)] lg:group-data-[collapsed=true]/acc:px-2 lg:group-data-[collapsed=true]/acc:py-1 lg:group-data-[collapsed=true]/acc:text-xs lg:group-data-[collapsed=true]/acc:text-[var(--background)] lg:group-data-[collapsed=true]/acc:opacity-0 lg:group-data-[collapsed=true]/acc:group-hover/link:opacity-100 lg:group-data-[collapsed=true]/acc:group-focus-visible/link:opacity-100">
            {l.label}
          </span>
        </Link>
          ))}
        </React.Fragment>
      ))}
    </nav>
  );
}
