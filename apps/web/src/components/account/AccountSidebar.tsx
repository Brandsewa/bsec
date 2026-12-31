"use client";

import React, { useEffect, useState } from "react";
import { AccountNav } from "./AccountNav.tsx";
import { LogoutButton } from "./LogoutButton.tsx";

const KEY = "bs-account-collapsed";

/**
 * The account area's frame: the menu and Sign out. On desktop it can be narrowed to icons, which gives
 * the page more room; the choice is kept for this browser. Phones show only the menu row.
 */
export function AccountSidebar({ trade, bookings = false, children }: { trade: boolean; bookings?: boolean; children: React.ReactNode }) {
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
    <div data-collapsed={collapsed} className="group/acc grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-12 lg:data-[collapsed=true]:grid-cols-[3.25rem_minmax(0,1fr)]">
      <aside className="min-w-0 lg:sticky lg:top-4 lg:z-10 lg:flex lg:h-[calc(100dvh-2rem)] lg:max-h-[46rem] lg:flex-col lg:self-start lg:py-2">
        <AccountNav trade={trade} bookings={bookings} />
        <div className="mt-auto hidden items-center gap-1 rounded-lg bg-white p-1 lg:flex lg:group-data-[collapsed=true]/acc:flex-col">
          <div className="min-w-0 flex-1">
            <LogoutButton fullWidth />
          </div>
          <button
            type="button"
            onClick={toggle}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand menu" : "Collapse menu"}
            title={collapsed ? "Expand menu" : "Collapse menu"}
            className="flex size-9 shrink-0 items-center justify-center rounded-md text-[var(--foreground)] hover:bg-[var(--muted)]"
          >
            <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d={collapsed ? "M4 4h16v16H4zM9 4v16M14 9l3 3-3 3" : "M4 4h16v16H4zM9 4v16M17 9l-3 3 3 3"} />
            </svg>
          </button>
        </div>
      </aside>
      <div className="bs-account-page min-w-0">{children}</div>
    </div>
  );
}
