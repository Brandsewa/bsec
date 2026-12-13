import type { ReactNode } from "react";
import { usePlatformBrand } from "@bs/ui";

/**
 * The platform (bcom) logo at the top of the sidebar: the full logo while it is open, the icon on the collapsed rail.
 * Which version shows follows the sidebar colour, not the page theme (`--sidebar-logo-*`, set in admin-theme-tokens.ts).
 */
export function SidebarBrand({ fallback }: { fallback: ReactNode }) {
  const brand = usePlatformBrand();
  const logo = brand?.tokens.logo;
  const fullLight = logo?.light.full ?? logo?.dark.full;
  const fullDark = logo?.dark.full ?? fullLight;
  const iconLight = logo?.light.icon ?? logo?.dark.icon;
  const iconDark = logo?.dark.icon ?? iconLight;
  const name = brand?.tokens.identity?.name || "BCOM";

  return (
    <>
      <div className="flex h-8 items-center px-2 group-data-[collapsible=icon]:hidden">
        {fullLight && fullDark ? (
          <>
            <img src={fullLight.url} alt={name} className="[display:var(--sidebar-logo-on-light,none)] h-6 max-w-full object-contain object-left" />
            <img src={fullDark.url} alt={name} className="[display:var(--sidebar-logo-on-dark,block)] h-6 max-w-full object-contain object-left" />
          </>
        ) : (
          fallback
        )}
      </div>
      {iconLight && iconDark ? (
        <div className="hidden h-8 items-center justify-center group-data-[collapsible=icon]:flex">
          <img src={iconLight.url} alt={name} className="[display:var(--sidebar-logo-on-light,none)] size-6 object-contain" />
          <img src={iconDark.url} alt={name} className="[display:var(--sidebar-logo-on-dark,block)] size-6 object-contain" />
        </div>
      ) : null}
    </>
  );
}
