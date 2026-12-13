/**
 * The browser side of the wishlist (ADR-059). A guest's list lives in localStorage as product and variant ids; a signed-in
 * shopper's lives on the server and is only held in memory here, so signing out leaves nothing on a shared device.
 */
export interface WishRef {
  productId: string;
  variantId?: string | null;
}

export const WISH_EVENT = "wishlist-changed";
const KEY = "bs_wish";
const LIMIT = 200;

const isMember = () => document.body.dataset.wishlist === "member";

export function readGuest(): WishRef[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? (raw as WishRef[]).filter((r) => typeof r?.productId === "string").slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

function writeGuest(list: WishRef[]) {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the list lasts until the page is left.
  }
}

export async function api(path: string, method: string, body?: unknown): Promise<Response> {
  const res = await fetch(`/api/storefront/wishlist${path}`, { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error ?? "Something went wrong");
  }
  return res;
}

let items: WishRef[] = [];
let loaded: Promise<void> | null = null;
let loadedFor = "";

const announce = () => window.dispatchEvent(new CustomEvent(WISH_EVENT));

/** Loads the list once per signed-in or guest state, merging the guest list into the account after a sign-in. */
export function loadWishlist(): Promise<void> {
  const who = document.body.dataset.wishlist ?? "";
  if (loaded && who === loadedFor) return loaded;
  loadedFor = who;
  loaded = (async () => {
    if (!isMember()) {
      items = readGuest();
    } else {
      const guest = readGuest();
      if (guest.length) {
        await api("/merge", "POST", { items: guest });
        writeGuest([]);
      }
      items = ((await (await api("", "GET")).json()) as { items: WishRef[] }).items;
    }
    announce();
  })().catch(() => {
    loaded = null; // try again on the next interaction
  });
  return loaded;
}

export const savedItems = () => items;
export const isSaved = (productId: string) => items.some((i) => i.productId === productId);

/** Saves or removes at once, and puts the list back if the server says no. */
export async function setSaved(ref: WishRef, saved: boolean, reason: "removed" | "moved_to_cart" = "removed"): Promise<void> {
  await loadWishlist();
  const before = items;
  const rest = items.filter((i) => i.productId !== ref.productId);
  if (saved && rest.length >= LIMIT) throw new Error(`You can save up to ${LIMIT} products`);
  items = saved ? [{ productId: ref.productId, variantId: ref.variantId ?? null }, ...rest] : rest;
  announce();
  try {
    if (!isMember()) writeGuest(items);
    else if (saved) await api("", "POST", ref);
    else await api("", "DELETE", { productId: ref.productId, reason });
  } catch (err) {
    items = before;
    announce();
    throw err;
  }
  if (saved) (window as { bsTrack?: (t: string) => void }).bsTrack?.("add_to_wishlist");
}
