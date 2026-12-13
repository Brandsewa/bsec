import { useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { House, Menu, Package, ShoppingBag } from "lucide-react";
import { cn, useSidebar } from "@bs/ui";

const ITEM = "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs text-muted-foreground";

/** Thumb-reach navigation for the essentials on a phone (ADR-063); everything else stays in the menu drawer. */
export function MobileTabBar({ hrefs, activeHref }: { hrefs: string[]; activeHref: string }) {
  const { setOpenMobile } = useSidebar();
  // A tap in the menu drawer goes somewhere: close it, or it stays over the new page.
  useEffect(() => setOpenMobile(false), [activeHref, setOpenMobile]);
  const tabs = [
    { href: "/", label: "Home", icon: House },
    { href: "/orders", label: "Orders", icon: ShoppingBag },
    { href: "/products", label: "Products", icon: Package },
  ].filter((t) => hrefs.includes(t.href));
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border-soft bg-background pb-[env(safe-area-inset-bottom,0px)] md:hidden"
    >
      {tabs.map(({ href, label, icon: Icon }) => {
        const active = activeHref === href || (href !== "/" && activeHref.startsWith(`${href}/`));
        return (
          <Link key={href} to={href} aria-current={active ? "page" : undefined} className={cn(ITEM, active && "font-semibold text-foreground")}>
            <Icon aria-hidden className="size-5" />
            {label}
          </Link>
        );
      })}
      <button type="button" className={ITEM} onClick={() => setOpenMobile(true)}>
        <Menu aria-hidden className="size-5" />
        More
      </button>
    </nav>
  );
}
