import { disableNativePush, isNativeApp, syncNativePush } from "./native.ts";
import { client } from "./orpc.ts";

/** Browser side of push alerts and "Add to Home Screen" (ADR-063). Everything is feature-detected. */

export function registerServiceWorker(): void {
  // The Android app has its own alerts and offline page, and a service worker would get in the way of its bridge.
  if (isNativeApp() || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => undefined));
}

export function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

/** iPadOS reports itself as a Mac, so touch support tells them apart. */
export function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Mac") && navigator.maxTouchPoints > 1);
}

/** Chrome and Edge offer their own install prompt; it can only be shown from a tap, so it is kept until then. */
type InstallPromptEvent = Event & { prompt: () => Promise<unknown> };
let installEvent: InstallPromptEvent | null = null;
const installListeners = new Set<() => void>();
const notify = () => installListeners.forEach((l) => l());

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvent = e as InstallPromptEvent;
  notify();
});
window.addEventListener("appinstalled", () => {
  installEvent = null;
  notify();
});

export const installPrompt = {
  subscribe(listener: () => void): () => void {
    installListeners.add(listener);
    return () => installListeners.delete(listener);
  },
  available: (): boolean => installEvent !== null,
  async show(): Promise<void> {
    const event = installEvent;
    installEvent = null;
    await event?.prompt();
    notify();
  },
};

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function save(subscription: PushSubscription): Promise<void> {
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error("The browser did not return a complete subscription");
  await client.admin.notifications.pushSubscribe({ endpoint, p256dh: keys.p256dh, auth: keys.auth });
}

/** Call from a tap: browsers only ask for notification permission in answer to one. */
export async function enablePush(publicKey: string): Promise<"on" | "denied"> {
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  await save(subscription);
  return "on";
}

export async function disablePush(): Promise<void> {
  if (isNativeApp()) return disableNativePush();
  const subscription = await currentSubscription();
  if (!subscription) return;
  // Unsubscribing first stops alerts even if the server cannot be reached; it prunes the dead address on its next send.
  await subscription.unsubscribe();
  await client.admin.notifications.pushUnsubscribe({ endpoint: subscription.endpoint }).catch(() => undefined);
}

/** Re-registers a device that already opted in, for example after "sign out other devices" removed it on the server. */
export async function syncPush(): Promise<void> {
  if (isNativeApp()) return syncNativePush();
  if (!pushSupported() || Notification.permission !== "granted") return;
  const subscription = await currentSubscription();
  if (subscription) await save(subscription);
}
