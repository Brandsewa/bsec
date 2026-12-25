import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { PlatformLogo, usePlatformBrand } from "@bs/ui";
import { DEFAULT_LOGIN_PANEL, fetchLoginPanel } from "../lib/login-panel.ts";

/**
 * The staff sign-in screens (Loopo's auth pages, owner 2026-12-25). By default the form sits on the soft frame colour with
 * the logo top-left, beside a rounded panel whose text, colours and picture are edited in Super Admin; the panel is hidden
 * on phones and tablets. `centered` shows one small card instead (password recovery). Both follow light and dark mode.
 */
export function SplitAuthShell({ title, description, icon, centered = false, children }: { title?: string; description?: string; icon?: ReactNode; centered?: boolean; children: ReactNode }) {
  const { data } = useQuery({ queryKey: ["login-panel"], queryFn: fetchLoginPanel, staleTime: 60_000, placeholderData: DEFAULT_LOGIN_PANEL });
  const panel = data ?? DEFAULT_LOGIN_PANEL;
  const brand = usePlatformBrand();
  const hasLogo = Boolean(brand && (brand.tokens.logo.dark.full || brand.tokens.logo.light.full));

  const logo = hasLogo ? <PlatformLogo /> : <span className="text-xl font-extrabold tracking-[0.2em]">{brand?.tokens.identity?.name?.toUpperCase() || "BCOM"}</span>;
  const heading = title ? (
    <div className="grid justify-items-center gap-1.5 text-center">
      {icon ? <span className="mb-1 flex size-10 items-center justify-center rounded-(--radius-field) bg-brand-soft text-brand-ink">{icon}</span> : null}
      <h1 className={centered ? "text-xl font-semibold tracking-tight" : "text-2xl font-semibold tracking-tight"}>{title}</h1>
      {description ? <p className="text-[13px] text-balance text-muted-foreground">{description}</p> : null}
    </div>
  ) : null;

  return (
    <div data-auth className="flex min-h-dvh bg-canvas text-foreground">
      <main className="flex flex-1 flex-col px-5 py-6 sm:px-8">
        <div className="flex h-9 items-center">{logo}</div>
        <div className="flex flex-1 items-center justify-center py-8">
          <div className={centered ? "grid w-full max-w-[380px] gap-6 rounded-(--radius-panel) border border-border-soft bg-card p-7 shadow-sm" : "grid w-full max-w-[380px] gap-6"}>
            {heading}
            {children}
          </div>
        </div>
      </main>
      {centered ? null : (
        <aside
          aria-label="About"
          className={`m-3 hidden flex-col gap-4 rounded-(--radius-panel) p-14 lg:flex lg:w-1/2 ${panel.verticalAlign === "top" ? "justify-start" : panel.verticalAlign === "bottom" ? "justify-end" : "justify-center"}`}
          style={{
            backgroundImage: `${panel.imageUrl ? `url("${panel.imageUrl}"), ` : ""}linear-gradient(135deg, ${panel.backgroundFrom}, ${panel.backgroundTo})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            color: panel.textColor,
          }}
        >
          <h2 className="max-w-md text-balance text-3xl font-semibold leading-tight tracking-tight">{panel.heading}</h2>
          {panel.body ? <p className="max-w-md text-pretty text-base opacity-90">{panel.body}</p> : null}
        </aside>
      )}
    </div>
  );
}
