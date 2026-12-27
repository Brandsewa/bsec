import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBlocker } from "@tanstack/react-router";
import { ConfirmDialog, cn } from "@bs/ui";

/** The element in the page header where a section's primary action (Save changes) is shown. */
const ActionsSlot = createContext<HTMLElement | null>(null);

/**
 * Consistent frame for one settings section: title and description on the left, primary actions on the right,
 * then the content in a single card whose parts are separated by dividers (no nested cards).
 * `width="wide"` lets editors such as Branding use the full content column.
 */
export function SettingsPageFrame({
  title,
  description,
  width = "narrow",
  layout = "cards",
  children,
}: {
  title: string;
  description?: ReactNode;
  width?: "narrow" | "wide";
  layout?: "cards" | "single-card";
  children: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <ActionsSlot.Provider value={slot}>
      <div data-slot="settings-frame" className={cn("grid min-w-0 grid-cols-1 gap-5", width === "narrow" && "max-w-3xl")}>
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-foreground">{title}</h1>
            {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
          </div>
          <div ref={setSlot} className="flex shrink-0 flex-wrap items-center gap-2 empty:hidden" />
        </header>
        {layout === "single-card" ? (
          <div data-slot="card" className="rounded-(--radius-card) border border-border bg-background">{children}</div>
        ) : (
          <div className="grid min-w-0 grid-cols-1 gap-4">{children}</div>
        )}
      </div>
    </ActionsSlot.Provider>
  );
}

/**
 * Puts buttons into the page header from anywhere inside the frame, so a form deep in the tree can expose
 * its Save button next to the title (use `<Button type="submit" form="the-form-id">`).
 */
export function HeaderActions({ children }: { children: ReactNode }) {
  const slot = useContext(ActionsSlot);
  return slot ? createPortal(children, slot) : null;
}

/** One card/section of related settings. Can be rendered as a standalone Card or inside a group. */
export function SettingsCard({
  id,
  title,
  description,
  actions,
  children,
  className,
}: {
  id?: string | undefined;
  title?: string | undefined;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string | undefined;
}) {
  return (
    <div id={id} data-slot="card" className={cn("min-w-0 scroll-mt-20 rounded-(--radius-card) border border-border-soft bg-background p-4 shadow-xs", className)}>
      {title || description || actions ? (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-60">
            {title ? <h2 className="text-sm font-semibold text-foreground">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-xs/relaxed text-muted-foreground">{description}</p> : null}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className="min-w-0 space-y-4">{children}</div>
    </div>
  );
}

/** Explanatory or cautionary text, set apart from the fields in a tinted box. */
export function SettingsNote({ tone = "info", children }: { tone?: "info" | "warning"; children: ReactNode }) {
  return (
    <div role={tone === "warning" ? "status" : "note"} className={cn("flex gap-2 rounded-md p-3 text-xs/relaxed text-foreground", tone === "warning" ? "bg-warning-soft" : "bg-info-soft")}>
      <svg aria-hidden viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" className={cn("mt-0.5 size-3.5 shrink-0", tone === "warning" ? "text-warning" : "text-info")}>
        <circle cx="8" cy="8" r="6.3" />
        <path d="M8 7.3v3.4M8 5.2v.1" strokeLinecap="round" />
      </svg>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** One group of related settings inside a single-card frame or standalone section. */
export function SettingsSection({
  title,
  description,
  actions,
  children,
  asCard = false,
}: {
  title?: string | undefined;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  asCard?: boolean | undefined;
}) {
  if (asCard) {
    return (
      <SettingsCard title={title} description={description} actions={actions}>
        {children}
      </SettingsCard>
    );
  }

  return (
    <section className="grid gap-3 border-t border-border p-3.5 first:border-t-0 md:p-4">
      {title || actions ? (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title ? <h2 className="text-sm font-semibold text-foreground">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-xs/relaxed text-muted-foreground">{description}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/**
 * Warns before leaving a section (or the tab) with unsaved changes. Render the returned node anywhere in the
 * section. Switching sections with nothing changed is instant and never prompts.
 */
export function useUnsavedGuard(dirty: boolean): ReactNode {
  const blocker = useBlocker({
    shouldBlockFn: () => dirty,
    enableBeforeUnload: () => dirty,
    withResolver: true,
  });
  return (
    <ConfirmDialog
      open={blocker.status === "blocked"}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.();
      }}
      title="Discard unsaved changes?"
      description="You have changes in this section that have not been saved."
      confirmLabel="Discard changes"
      cancelLabel="Keep editing"
      destructive
      onConfirm={() => blocker.proceed?.()}
    />
  );
}
