import React from "react";
import { AuthCardSkeleton } from "@bs/ui";

/** One pulsing bar. The storefront draws it from `--muted` explicitly: the shared `bg-muted` class resolved to the card colour here, which left an empty outlined box. */
function Bar({ className }: { className: string }) {
  return <div aria-hidden className={`animate-pulse rounded-md bg-[var(--muted)] ${className}`} />;
}

/** Placeholder while an account tab or token page loads. `card` is an auth card skeleton, `list` fills the content column next to the account navigation. */
export function AccountSkeleton({ variant = "list" }: { variant?: "list" | "card" }) {
  if (variant === "card") {
    return <AuthCardSkeleton />;
  }
  return (
    <div aria-hidden className="space-y-4">
      <Bar className="h-6 w-48" />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="bs-acc-card space-y-3 p-3.5">
            <Bar className="h-3.5 w-20" />
            <Bar className="h-6 w-16" />
          </div>
        ))}
      </div>
      <div className="bs-acc-card divide-y divide-[var(--border-soft)]">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="p-3">
            <Bar className="h-4 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
