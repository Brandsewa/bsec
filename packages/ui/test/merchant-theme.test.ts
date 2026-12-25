import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Text pairs of the merchant theme must meet WCAG AA (4.5:1) in both colour modes. Read from the CSS itself. */
const css = readFileSync(new URL("../src/styles/themes/merchant.css", import.meta.url), "utf8");

function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  return Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1]!, m[2]!]));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["foreground", "card"],
  ["foreground-2", "card"],
  ["muted-foreground", "card"],
  ["muted-foreground", "canvas"],
  ["primary-foreground", "primary"],
  ["brand-ink", "brand-soft"],
  ["success", "success-soft"],
  ["warning", "warning-soft"],
  ["destructive", "destructive-soft"],
  ["destructive-foreground", "destructive"],
  ["info", "info-soft"],
];

const light = tokens("html:root");
const dark = { ...light, ...tokens('html:root[data-theme="dark"]') };

describe.each([
  ["light", light],
  ["dark", dark],
])("merchant theme, %s", (_mode, t) => {
  it.each(PAIRS)("%s on %s is readable", (fg, bg) => {
    expect(t[fg], `--${fg}`).toBeDefined();
    expect(t[bg], `--${bg}`).toBeDefined();
    expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(4.5);
  });
});
