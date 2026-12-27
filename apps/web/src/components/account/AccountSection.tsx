import React from "react";

/** A titled card in the dashboard's manner: the title on the head strip, the content on a sheet with rounded top corners. */
export function AccountSection({ title, action, children, flush = false, label }: { title: string; action?: React.ReactNode; children: React.ReactNode; flush?: boolean; label?: string }) {
  return (
    <section className="bs-acc-card min-w-0 overflow-hidden" aria-label={label ?? title}>
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 px-3.5 py-1.5">
        <h2 className="text-[13px] font-medium text-[var(--muted-foreground)]">{title}</h2>
        {action}
      </div>
      <div className={`rounded-t-xl border-t border-[var(--acc-line,var(--border))] ${flush ? "" : "p-3.5"}`}>{children}</div>
    </section>
  );
}
