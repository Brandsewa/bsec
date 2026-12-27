"use client";

import * as React from "react";
import { KeyRound, LockKeyhole, MailCheck, UserPlus } from "lucide-react";
import { ThemeToggle } from "../theme/index.ts";
import { Card } from "../components/ui/card.tsx";
import { cn } from "../lib/cn.ts";
import { PlatformLogo, usePlatformLogoSet } from "./platform-brand.tsx";

const ICONS = { lock: LockKeyhole, user: UserPlus, key: KeyRound, mail: MailCheck };

export interface AuthShellProps {
  brand?: {
    logo?: React.ReactNode;
    name?: string;
  };
  title: string;
  description?: string;
  subtitle?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  variant?: "platform" | "store" | "centered";
  /** The title is the product name (not a page heading): the saved platform logo replaces it, leaving only a screen-reader heading. */
  titleIsBrand?: boolean;
  aside?: React.ReactNode;
  /** Store pages: a small picture of what the card is for, in a tinted tile above the title. */
  icon?: keyof typeof ICONS;
  className?: string;
}

export function AuthShell({
  brand,
  title,
  description,
  subtitle,
  children,
  footer,
  variant = "platform",
  titleIsBrand = false,
  aside,
  icon,
  className,
}: AuthShellProps) {
  const desc = description ?? subtitle;
  const Icon = icon ? ICONS[icon] : null;
  const brandName = brand?.name;
  // The saved platform logo replaces the old icon and name on staff sign-in pages (not on a store's customer pages).
  const platformLogo = usePlatformLogoSet() && variant !== "store";
  const brandLogo = platformLogo ? undefined : brand?.logo;

  return (
    <div
      {...(variant === "store" ? {} : { "data-auth": true })}
      className={cn(
        "w-full flex text-[var(--foreground)] relative",
        // A store's sign-in sits inside the store's header and bottom bar: it fills what is left, centred, and does not scroll.
        // It paints no background of its own, so the merchant's page colour (set on the body) shows through.
        variant === "store" ? "min-h-[calc(100dvh-10.5rem)] md:min-h-[calc(100dvh-8rem)] bg-[var(--muted)]/50" : "min-h-screen bg-[var(--canvas)]",
        className,
      )}
    >
      {/* Staff screens can switch theme; a store's customer sign-in is always light (no dark store theme yet). */}
      {variant === "store" ? null : (
        <div className="absolute top-4 right-4 z-50">
          <ThemeToggle />
        </div>
      )}

      <div className={cn("flex-1 flex flex-col justify-center items-center px-4 sm:px-6 lg:px-8", variant === "store" ? "py-4" : "py-12")}>
        <div className="w-full max-w-[400px] space-y-6">
          {/* A store's pages hold everything in one card (Loopo's layout), in the store's own colours. */}
          {variant === "store" ? (
            <Card className="gap-5 rounded-(--radius-panel) border border-[var(--border)] bg-[var(--card)] p-6 shadow-sm sm:p-7">
              <div className="grid justify-items-center gap-1.5 text-center">
                {Icon ? (
                  <span className="mb-1 flex size-10 items-center justify-center rounded-(--radius-field) bg-[var(--brand-soft)] text-[var(--brand-ink)]">
                    <Icon className="size-5" aria-hidden />
                  </span>
                ) : null}
                <h1 className="text-xl font-semibold tracking-tight text-[var(--foreground)]">{title}</h1>
                {desc ? <p className="text-xs text-balance text-[var(--muted-foreground)]">{desc}</p> : null}
              </div>
              <div>{children}</div>
            </Card>
          ) : (
            <>
              <div className="flex flex-col items-center text-center space-y-2">
                {brandLogo ? <div className="h-10 w-10 flex items-center justify-center">{brandLogo}</div> : <PlatformLogo />}
                {brandName && !platformLogo ? <div className="text-xs font-semibold tracking-wider uppercase text-[var(--muted-foreground)]">{brandName}</div> : null}
                <h1 className={cn("text-2xl font-semibold tracking-tight text-[var(--foreground)]", titleIsBrand && platformLogo && "sr-only")}>{title}</h1>
                {desc && !(titleIsBrand && platformLogo) && <p className="text-xs text-[var(--muted-foreground)] text-balance">{desc}</p>}
              </div>

              {/* The sign-in form sits on the page; the short recovery forms get one small card. */}
              {variant === "centered" ? <Card className="rounded-(--radius-panel) border border-border-soft bg-[var(--card)] p-7 shadow-sm">{children}</Card> : <div>{children}</div>}
            </>
          )}

          {/* Optional Footer */}
          {footer && (
            <div className="text-center text-xs text-[var(--muted-foreground)]">
              {footer}
            </div>
          )}
        </div>
      </div>

      {/* Optional Aside Desktop split panel */}
      {aside && (
        <div className="hidden lg:flex flex-1 relative bg-[var(--muted)] border-l border-[var(--border)] items-center justify-center p-12 overflow-hidden">
          {aside}
        </div>
      )}
    </div>
  );
}
