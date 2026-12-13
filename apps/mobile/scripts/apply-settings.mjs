// Puts the name, icon, colours and version set in Super Admin (Mobile apps) into the Android project before a build.
// Without saved settings, or if the platform cannot be reached, the committed defaults are built. ADR-064.
import { appendFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";

const RES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../android/app/src/main/res");
const SOURCE = process.env.APP_CONFIG_URL || "https://bcom.si/api/app-config/android";
const DENSITIES = [["mdpi", 48], ["hdpi", 72], ["xhdpi", 96], ["xxhdpi", 144], ["xxxhdpi", 192]];

const colour = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(value ?? "") ? value : fallback);
/** Android string resources: XML entities, and a backslash before quotes. */
export const androidString = (value) =>
  value.replace(/\\/g, "\\\\").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/(["'])/g, "\\$1").replace(/^([@?])/, "\\$1");

export async function writeIcons(image, style, resDir = RES) {
  for (const [density, size] of DENSITIES) {
    // Adaptive icons are drawn on 108 units of which the launcher shows the middle 72, in its own shape.
    const canvas = Math.round(size * 2.25);
    const inner = style === "full" ? canvas : Math.round(size * 1.375);
    const art = await sharp(image).resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    const pad = Math.floor((canvas - inner) / 2);
    const foreground = await sharp(art)
      .extend({ top: pad, left: pad, bottom: canvas - inner - pad, right: canvas - inner - pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    const dir = path.join(resDir, `mipmap-${density}`);
    writeFileSync(path.join(dir, "ic_launcher_foreground.png"), foreground);
  }
}

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res.json();
}

async function main() {
  let config;
  try {
    config = await fetchJson(SOURCE);
  } catch (err) {
    console.log(`::warning::App settings could not be read, building the defaults: ${err.message}`);
    return;
  }
  const name = String(config.appName ?? "").trim().slice(0, 30) || "Store Admin";
  const background = colour(config.iconBackground, "#12734a");
  const xml = (body) => `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${body}\n</resources>\n`;

  writeFileSync(
    path.join(RES, "values/strings.xml"),
    xml([["app_name", name], ["title_activity_main", name], ["package_name", "si.bcom.admin"], ["custom_url_scheme", "si.bcom.admin"]].map(([k, v]) => `    <string name="${k}">${androidString(v)}</string>`).join("\n")),
  );
  writeFileSync(path.join(RES, "values/ic_launcher_background.xml"), xml(`    <color name="ic_launcher_background">${background}</color>`));
  writeFileSync(path.join(RES, "values/splash_colours.xml"), xml(`    <color name="splash_background">${colour(config.splashBackground, background)}</color>`));

  if (config.iconUrl) {
    // An icon that was asked for and cannot be used fails the build: handing out the old one would look like success.
    const res = await fetch(config.iconUrl, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`The app icon could not be downloaded (${res.status})`);
    const image = Buffer.from(await res.arrayBuffer());
    if (image.length > 5 * 1024 * 1024) throw new Error("The app icon is larger than 5 MB");
    await writeIcons(image, config.iconStyle);
  }

  if (/^\d{1,3}\.\d{1,3}(\.\d{1,4})?$/.test(config.versionName ?? "") && process.env.GITHUB_ENV) {
    appendFileSync(process.env.GITHUB_ENV, `ORG_GRADLE_PROJECT_appVersionName=${config.versionName}\n`);
  }
  console.log(`Building "${name}" version ${config.versionName}${config.iconUrl ? " with the uploaded icon" : ""}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
