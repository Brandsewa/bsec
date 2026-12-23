/** One date, money and size format for the whole Super Admin. Dates are shown in India time, where the platform is run. */
import { formatMoney } from "@bs/contracts/money";

type Dateish = string | number | Date | null | undefined;
const TZ = "Asia/Kolkata";
const DATE = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const DATE_TIME = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ });
const DAY_MONTH = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: TZ });

const valid = (d: Dateish): Date | null => {
  if (d === null || d === undefined || d === "") return null;
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? null : x;
};

/** 23 Dec 2026 */
export const fmtDate = (d: Dateish, empty = "–"): string => {
  const x = valid(d);
  return x ? DATE.format(x) : empty;
};
/** 23 Dec 2026, 4:05 pm */
export const fmtDateTime = (d: Dateish, empty = "–"): string => {
  const x = valid(d);
  return x ? DATE_TIME.format(x) : empty;
};
/** 23 Dec */
export const fmtDay = (d: Dateish): string => {
  const x = valid(d);
  return x ? DAY_MONTH.format(x) : "–";
};

/** "in 3 days", "today", "2 days ago". */
export function fmtDaysFromNow(d: Dateish): string {
  const x = valid(d);
  if (!x) return "–";
  const days = Math.round((x.getTime() - Date.now()) / 86_400_000);
  if (days === 0) return "today";
  const n = Math.abs(days);
  const text = `${n} day${n === 1 ? "" : "s"}`;
  return days > 0 ? `in ${text}` : `${text} ago`;
}

export const money = (minor: number, currency: string | null | undefined): string => formatMoney(minor, currency || "INR");

export function fmtBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${Number((bytes / 1024 ** i).toFixed(1))} ${units[i]}`;
}

export const count = (n: number): string => n.toLocaleString("en-IN");
export const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;

/** snake_case or dotted code to words, for values that have no written label. */
export const words = (code: string): string => {
  const s = code.replace(/[._-]+/g, " ").trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
