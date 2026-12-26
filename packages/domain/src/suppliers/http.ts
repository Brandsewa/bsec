/** Shared HTTP for the supplier adapters: fixed host, timeout, no redirects, and errors sorted by what a retry may do. */
import { SupplierError, type SupplierFetch } from "./types.ts";

const TIMEOUT_MS = 20_000;

const clip = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 300);

/** The readable part of either supplier's error body (problem+json, {message}, {errors[]} or plain text). */
function errorText(body: unknown, status: number): string {
  if (typeof body === "string" && body.trim()) return clip(body);
  if (body && typeof body === "object") {
    const o = body as Record<string, unknown>;
    const list = Array.isArray(o.errors) ? o.errors.map((e) => (e as { message?: string })?.message).filter(Boolean).join("; ") : "";
    const text = [o.detail, o.message, list, o.title].find((v): v is string => typeof v === "string" && v.trim() !== "");
    if (text) return clip(text);
  }
  return `The supplier answered with status ${status}`;
}

export async function supplierRequest<T>(
  fetchFn: SupplierFetch,
  url: string,
  init: { method?: string; headers: Record<string, string>; body?: unknown },
): Promise<T> {
  let res: Response;
  let text: string;
  try {
    res = await fetchFn(url, {
      method: init.method ?? "GET",
      headers: { accept: "application/json", ...(init.body === undefined ? {} : { "content-type": "application/json" }), ...init.headers },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch {
    throw new SupplierError("unavailable", "The supplier could not be reached");
  }
  let body: unknown = text;
  try {
    body = text ? (JSON.parse(text) as unknown) : null;
  } catch {
    // A plain-text body, or a truncated one.
  }
  if (res.ok) {
    if (typeof body === "string") throw new SupplierError("unavailable", "The supplier sent an unreadable reply");
    return body as T;
  }
  const message = errorText(body, res.status);
  if (res.status === 401 || res.status === 403) throw new SupplierError("auth", message);
  if (res.status === 404) throw new SupplierError("not_found", message);
  if (res.status === 429) {
    const wait = Number(res.headers.get("retry-after"));
    throw new SupplierError("rate_limit", "The supplier asked us to slow down", Number.isFinite(wait) && wait > 0 ? wait : 60);
  }
  if (res.status === 408 || res.status >= 500) throw new SupplierError("unavailable", message);
  throw new SupplierError("rejected", message, null, res.status);
}

/** Plain text from a supplier description that may carry HTML. Never stored as markup (ADR-010). */
export function plainText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/<\s*(br|\/p|\/li|\/h[1-6]|\/div)\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 20_000);
}

export const httpsUrl = (v: unknown): string | null => (typeof v === "string" && /^https:\/\/\S+$/i.test(v) ? v : null);
