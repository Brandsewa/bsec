/**
 * Colours of the admin sidebar (Settings > Branding). One resolver for the live sidebar and the settings preview, so what a
 * merchant sees while picking is what the team gets. With nothing set, the sidebar is the theme's own (merchant.css),
 * light in light mode and dark in dark mode.
 */

export interface AdminModeColors {
  sidebar?: string | null | undefined;
  sidebarText?: string | null | undefined;
  hover?: string | null | undefined;
  hoverText?: string | null | undefined;
  /** The page panel and its cards. */
  page?: string | null | undefined;
}

/** The theme's sidebar, repeated here for the settings preview. Keep in step with merchant.css. */
export const DEFAULT_SIDEBARS = {
  light: { sidebar: "#ffffff", text: "#2d2d2d", hover: "#f4f4f5" },
  dark: { sidebar: "#0a0a0a", text: "#d6d6d6", hover: "#18181b" },
} as const;
export type ColorMode = keyof typeof DEFAULT_SIDEBARS;
const DARK_TEXT = "#18181b";
const LIGHT_TEXT = "#fafafa";

/** Share of the text colour mixed into the sidebar for hovered rows and dividers: visible, never a bright line. */
const TINT = 0.14;
const HEX = /^#[0-9a-fA-F]{6}$/;

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((n) => {
    const v = n / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** True when dark text reads better on this colour than white text. */
export function isLightColor(hex: string): boolean {
  return contrast(hex, DARK_TEXT) > contrast(hex, "#ffffff");
}

function mix(top: string, base: string, share: number): string {
  const [t, b] = [channels(top), channels(base)];
  return `#${t.map((v, i) => Math.round(v * share + (b[i] ?? 0) * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
}

const pick = (v: string | null | undefined): string | undefined => (v && HEX.test(v) ? v.toLowerCase() : undefined);

export function resolveAdminColors(chosen?: AdminModeColors, mode: ColorMode = "light") {
  const theme = DEFAULT_SIDEBARS[mode];
  const chosenSidebar = pick(chosen?.sidebar);
  const chosenText = pick(chosen?.sidebarText);
  // Only one of the pair chosen: the other one follows it, so a white sidebar never gets the white default text.
  const sidebar = chosenSidebar ?? (chosenText ? (isLightColor(chosenText) ? DARK_TEXT : "#ffffff") : theme.sidebar);
  const text = chosenText ?? (chosenSidebar ? (isLightColor(sidebar) ? DARK_TEXT : LIGHT_TEXT) : theme.text);
  const untouched = !chosenSidebar && !chosenText;
  const tint = mix(text, sidebar, TINT);
  return {
    sidebar,
    text,
    hover: pick(chosen?.hover) ?? (untouched ? theme.hover : tint),
    hoverText: pick(chosen?.hoverText) ?? text,
    border: tint,
    /** The sidebar is a light surface: it takes the logo drawn for light backgrounds. */
    light: isLightColor(sidebar),
  };
}

/**
 * The top bar shares the sidebar's frame, so with chosen colours its text, search box and buttons take theirs from the
 * sidebar too. Only emitted then: the theme's own top bar is left as it is.
 */
const surface = (share: number) => `color-mix(in srgb,var(--sidebar-foreground) ${share}%,var(--sidebar))`;
const CHROME = [
  "--foreground:var(--sidebar-foreground)",
  `--muted-foreground:${surface(68)}`,
  "--faint-foreground:var(--muted-foreground)",
  `--background:${surface(8)}`,
  `--card:${surface(8)}`,
  "--popover:var(--sidebar)",
  "--muted:var(--sidebar-border)",
  "--accent:var(--sidebar-accent)",
  "--accent-foreground:var(--sidebar-accent-foreground)",
  "--border:var(--sidebar-border)",
  "--border-soft:var(--sidebar-border)",
  "--input:var(--sidebar-border)",
  `--button-secondary-bg:${surface(8)}`,
  `--button-secondary-hover:${surface(14)}`,
  "color:var(--foreground)",
  "color-scheme:var(--sidebar-scheme)",
].join(";");

/** The theme's page panel, repeated here for the settings preview. Keep in step with merchant.css. */
export const DEFAULT_PAGES = { light: "#fafafa", dark: "#18181b" } as const;

/**
 * A chosen page colour. When it is light in dark mode (or dark in light mode) the theme's text and lines would vanish on
 * it, so they are worked out from the colour instead.
 */
function pageRule(selector: string, page: string, mode: ColorMode): string {
  const light = isLightColor(page);
  // In light mode cards stay white on the chosen page colour; otherwise the cards take it too.
  const vars = mode === "light" && light ? [`--background:${page}`] : [`--background:${page}`, `--card:${page}`];
  if (light !== (mode === "light")) {
    const text = light ? DARK_TEXT : LIGHT_TEXT;
    const tone = (share: number) => mix(text, page, share);
    vars.push(
      `--foreground:${text}`, `--foreground-2:${text}`, `--muted-foreground:${tone(0.68)}`, `--faint-foreground:${tone(0.55)}`,
      `--canvas:${tone(0.04)}`, `--border:${tone(0.16)}`, `--border-soft:${tone(0.11)}`, `--input:${tone(0.18)}`, `--muted:${tone(0.07)}`, `--accent:${tone(0.07)}`,
      `--surface-sunken:${tone(0.04)}`, `--popover:${page}`, `--popover-foreground:${text}`, `--card-foreground:${text}`,
      `--secondary:${tone(0.07)}`, `--secondary-foreground:${text}`, `--accent-foreground:${text}`, `--button-secondary-bg:${tone(0.07)}`,
      `--button-secondary-hover:${tone(0.12)}`, `--primary:${text}`, `--primary-foreground:${page}`, `color-scheme:${light ? "light" : "dark"}`,
    );
  }
  return `${selector}{${vars.join(";")}}`;
}

/** The CSS for one colour mode, for the `<style>` the shell adds. */
export function adminColorRule(selector: string, chosen?: AdminModeColors, mode: ColorMode = "light"): string {
  const c = resolveAdminColors(chosen, mode);
  const logo = [`--sidebar-logo-on-light:${c.light ? "block" : "none"}`, `--sidebar-logo-on-dark:${c.light ? "none" : "block"}`];
  const page = pick(chosen?.page);
  // The top bar must keep reading on the sidebar colour, whichever part of the frame was chosen.
  const frame = `${selector} [data-chrome]{${CHROME}}`;
  const panel = page ? pageRule(selector, page, mode) + frame : "";
  // Nothing chosen: the theme stylesheet colours the sidebar, so only the logo variant is set here.
  if (![chosen?.sidebar, chosen?.sidebarText, chosen?.hover, chosen?.hoverText].some(pick)) return `${selector}{${logo.join(";")}}${panel}`;
  return `${page ? pageRule(selector, page, mode) : ""}${selector}{${[
    `--sidebar:${c.sidebar}`,
    `--sidebar-foreground:${c.text}`,
    `--sidebar-accent:${c.hover}`,
    `--sidebar-accent-foreground:${c.hoverText}`,
    `--sidebar-border:${c.border}`,
    `--sidebar-destructive:${c.light ? "#b42318" : "#f87171"}`,
    `--sidebar-scheme:${c.light ? "light" : "dark"}`,
    ...logo,
  ].join(";")}}${frame}`;
}
