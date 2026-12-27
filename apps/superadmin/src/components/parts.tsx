/** Small shared pieces of the Super Admin: the side drawer, a facts list, a panel, and a table for short lists that need no paging. */
import type { ReactNode } from "react";
import { EmptyState, SharedDataTable, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, cn, type SharedColumn } from "@bs/ui";

/** Side drawer, about 40% of a desktop screen and full width on a phone. */
export function Drawer({ title, description, badge, onClose, children, footer }: { title: ReactNode; description?: ReactNode; badge?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <Sheet open onOpenChange={(o) => (o ? undefined : onClose())}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 data-[side=right]:sm:w-[40vw] data-[side=right]:sm:min-w-[480px] data-[side=right]:sm:max-w-[760px]">
        <SheetHeader className="border-b border-border p-5 pr-12">
          <SheetTitle className="flex flex-wrap items-center gap-2 text-base font-semibold break-words">
            {title}
            {badge}
          </SheetTitle>
          <SheetDescription className={description ? undefined : "sr-only"}>{description ?? "Details"}</SheetDescription>
        </SheetHeader>
        <div className="grid flex-1 content-start gap-6 overflow-y-auto p-5 text-sm">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border p-4">{footer}</div> : null}
      </SheetContent>
    </Sheet>
  );
}

/** Label and value pairs. Rows with no value are left out. */
export function Facts({ rows, className }: { rows: ReadonlyArray<readonly [label: string, value: ReactNode] | false | null | undefined>; className?: string }) {
  return (
    <dl className={cn("divide-y divide-border-soft text-sm", className)}>
      {rows.map((r) =>
        r && r[1] !== null && r[1] !== undefined && r[1] !== "" ? (
          <div key={r[0]} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 first:pt-0 last:pb-0">
            <dt className="text-muted-foreground">{r[0]}</dt>
            <dd className="min-w-0 text-right break-words text-foreground">{r[1]}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

/** A titled white panel, with an optional control on the right. */
export function Panel({ title, action, children, className }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-(--radius-card) border border-border-soft bg-card p-4", className)}>
      <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The shared table for a short, already loaded list: no search, no paging. Rows become cards on a phone. */
export function StaticTable<Row>({
  columns,
  rows,
  getRowId,
  empty,
  onOpen,
  rowActions,
  card,
}: {
  columns: SharedColumn<Row>[];
  rows: Row[];
  getRowId: (row: Row) => string;
  empty: { title: string; description?: string };
  onOpen?: (row: Row) => void;
  rowActions?: (row: Row) => ReactNode;
  card: (row: Row) => { title: ReactNode; badge?: ReactNode; lines: ReactNode[] };
}) {
  return (
    <SharedDataTable
      roomy
      columns={columns}
      rows={rows}
      getRowId={getRowId}
      isLoading={false}
      isFetching={false}
      error={null}
      empty={<EmptyState title={empty.title} {...(empty.description ? { description: empty.description } : {})} />}
      {...(onOpen ? { onRowClick: onOpen } : {})}
      {...(rowActions ? { rowActions } : {})}
      renderCard={(row) => <RowCard content={card(row)} actions={rowActions?.(row)} {...(onOpen ? { onOpen: () => onOpen(row) } : {})} />}
    />
  );
}

/** One row as a phone card. */
export function RowCard({ content, onOpen, before, actions }: { content: { title: ReactNode; badge?: ReactNode; lines: ReactNode[] }; onOpen?: () => void; before?: ReactNode; actions?: ReactNode }) {
  const body = (
    <>
      <span className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 text-sm font-medium break-words text-foreground">{content.title}</span>
        {content.badge}
      </span>
      {content.lines.filter(Boolean).map((line, i) => (
        <span key={i} className="mt-0.5 block text-xs break-words text-muted-foreground">
          {line}
        </span>
      ))}
    </>
  );
  return (
    <div className="flex items-start gap-2 p-3">
      {before}
      {onOpen ? (
        <button type="button" className="min-h-11 min-w-0 flex-1 rounded-md text-left focus-visible:outline-2 focus-visible:outline-ring" onClick={onOpen}>
          {body}
        </button>
      ) : (
        <div className="min-w-0 flex-1">{body}</div>
      )}
      {actions}
    </div>
  );
}

/** Heading of one tool inside a tab. */
export function ToolHeading({ title, description }: { title: string; description?: string }) {
  return (
    <div>
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {description ? <p className="mt-0.5 max-w-3xl text-sm text-muted-foreground">{description}</p> : null}
    </div>
  );
}
