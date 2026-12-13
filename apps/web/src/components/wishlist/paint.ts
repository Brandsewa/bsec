import { WISH_EVENT, isSaved, loadWishlist, savedItems, setSaved } from "./store.ts";

/** Reflects the list on every heart and header count. Writes only what differs, so the observer settles. */
function paint() {
  document.querySelectorAll<HTMLElement>("[data-wish]").forEach((b) => {
    const pressed = String(isSaved(b.dataset.wish ?? ""));
    if (b.getAttribute("aria-pressed") !== pressed) b.setAttribute("aria-pressed", pressed);
  });
  const count = savedItems().length;
  const text = count ? String(count) : "";
  document.querySelectorAll<HTMLElement>("[data-wish-count]").forEach((el) => {
    if (el.textContent !== text) el.textContent = text;
  });
}

/** A short visible message that screen readers also announce. */
function say(message: string) {
  let box = document.getElementById("bs-wish-status");
  if (!box) {
    box = document.createElement("div");
    box.id = "bs-wish-status";
    box.className = "bs-wish-status";
    box.setAttribute("role", "status");
    document.body.append(box);
  }
  box.textContent = message;
  clearTimeout(Number(box.dataset.timer));
  box.dataset.timer = String(setTimeout(() => (box.textContent = ""), 2500));
}

export async function toggle(button: HTMLElement) {
  const productId = button.dataset.wish;
  if (!productId) return;
  await loadWishlist();
  const next = !isSaved(productId);
  try {
    await setSaved({ productId, variantId: button.dataset.wishVariant || null }, next);
    say(next ? "Saved" : "Removed");
  } catch (e) {
    say(e instanceof Error ? e.message : "Could not update your saved items");
  }
}

export function startWishlist(): () => void {
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      paint();
    });
  };
  window.addEventListener(WISH_EVENT, paint);
  const observer = new MutationObserver(later);
  observer.observe(document.body, { childList: true, subtree: true });
  void loadWishlist().then(paint);
  return () => {
    window.removeEventListener(WISH_EVENT, paint);
    observer.disconnect();
  };
}
