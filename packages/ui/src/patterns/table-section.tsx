import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";

export interface TableSectionProps {
  title: string;
  /** Short line beside the title, such as "2 products". */
  note?: ReactNode;
  /** A link or small button for the whole section. */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Classes for the bordered box around the table or list. */
  boxClassName?: string;
}

/**
 * A titled table or list. The title sits on the page and the box has the only border: never put a table inside a
 * Card (docs/MERCHANT-DESIGN-SYSTEM.md, "No card inside a card").
 */
export function TableSection({ title, note, action, children, className, boxClassName }: TableSectionProps) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-2.5", className)} aria-label={title}>
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {note}
          {action}
        </div>
      </div>
      <div className={cn("overflow-hidden rounded-(--radius-card) border border-border-soft bg-card", boxClassName)}>{children}</div>
    </section>
  );
}
