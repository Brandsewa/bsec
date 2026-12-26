"use client";

import React, { useEffect, useState } from "react";
import { AccountNav } from "./AccountNav.tsx";
import { LogoutButton } from "./LogoutButton.tsx";

const KEY = "bs-account-collapsed";

/**
 * The account area's frame: who is signed in, the menu and Sign out. On desktop it can be narrowed to icons, which gives
 * the page more room; the choice is kept for this browser. Phones keep the plain layout.
 */
export function AccountSidebar({ initials, name, email, trade, bookings = false, children }: { initials: string; name: string; email: string | null; trade: boolean; bookings?: boolean; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    // Read after hydration: the server has no storage.
    const timer = setTimeout(() => {
      try {
        setCollapsed(localStorage.getItem(KEY) === "1");
      } catch {
        // Blocked storage only forgets the choice.
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(KEY, next ? "1" : "0");
    } catch {
      // Blocked storage only forgets the choice.
    }
  }

  return (
    <div data-collapsed={collapsed} className="group/acc grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8 lg:data-[collapsed=true]:grid-cols-[4.25rem_minmax(0,1fr)]">
      <aside className="min-w-0 lg:sticky lg:top-6 lg:z-10 lg:flex lg:h-[calc(100dvh-3rem)] lg:max-h-[48rem] lg:flex-col lg:self-start lg:rounded-lg lg:border lg:border-[var(--border)] lg:bg-[var(--muted)] lg:p-3 lg:group-data-[collapsed=true]/acc:px-2">
        <div className="mb-3 flex items-center gap-3 lg:mb-3 lg:flex-col lg:items-start lg:gap-2 lg:border-b lg:border-[var(--border)] lg:px-2 lg:pb-3 lg:text-left lg:group-data-[collapsed=true]/acc:items-center lg:group-data-[collapsed=true]/acc:px-0">
          <span aria-hidden title={name} className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--foreground)] text-sm font-semibold uppercase text-[var(--background)]">
            {initials}
          </span>
          <div className="min-w-0 flex-1 lg:w-full lg:flex-none lg:group-data-[collapsed=true]/acc:sr-only">
            <p className="truncate text-sm font-semibold text-[var(--foreground)]">{name}</p>
            {email ? <p className="truncate text-xs leading-snug text-[var(--muted-foreground)]" title={email}>{email}</p> : null}
          </div>
          <div className="lg:hidden">
            <LogoutButton />
          </div>
        </div>
        <AccountNav trade={trade} bookings={bookings} />
        <div className="mt-auto hidden items-center gap-1 border-t border-[var(--border)] pt-3 lg:flex lg:group-data-[collapsed=true]/acc:flex-col">
          <div className="min-w-0 flex-1">
            <LogoutButton fullWidth />
          </div>
          <button
            type="button"
            onClick={toggle}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand menu" : "Collapse menu"}
            title={collapsed ? "Expand menu" : "Collapse menu"}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--muted-foreground)] hover:bg-[var(--background)] hover:text-[var(--foreground)]"
          >
            <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d={collapsed ? "M4 4h16v16H4zM9 4v16M14 9l3 3-3 3" : "M4 4h16v16H4zM9 4v16M17 9l-3 3 3 3"} />
            </svg>
          </button>
        </div>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
