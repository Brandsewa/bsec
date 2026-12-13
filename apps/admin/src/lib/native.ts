import { Capacitor, registerPlugin } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { client } from "./orpc.ts";

/** What differs when the admin runs inside the Android app (ADR-064, apps/mobile). Nothing here runs in a browser. */

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

/** Implemented in apps/mobile (BsecNativePlugin). */
const BsecNative = registerPlugin<{
  info(): Promise<{ push: boolean }>;
  googleSignIn(options: { serverClientId: string }): Promise<{ idToken: string }>;
}>("BsecNative");

const TOKEN_KEY = "bs-app-push-token";
const endpointFor = (token: string) => `fcm:${token}`;

/** False when the app was built without Firebase: asking for a token would then crash it. */
export async function nativePushAvailable(): Promise<boolean> {
  return (await BsecNative.info().catch(() => ({ push: false }))).push;
}

export async function nativePushState(): Promise<{ on: boolean; denied: boolean }> {
  const { receive } = await PushNotifications.checkPermissions();
  return { on: receive === "granted" && localStorage.getItem(TOKEN_KEY) !== null, denied: receive === "denied" };
}

async function requestToken(): Promise<string> {
  const { promise: token, resolve: done, reject: fail } = Promise.withResolvers<string>();
  const listeners = [
    await PushNotifications.addListener("registration", (t) => done(t.value)),
    await PushNotifications.addListener("registrationError", (e) => fail(new Error(e.error))),
  ];
  const timer = setTimeout(() => fail(new Error("The phone did not answer")), 15_000);
  try {
    await PushNotifications.register();
    return await token;
  } finally {
    clearTimeout(timer);
    await Promise.all(listeners.map((l) => l.remove()));
  }
}

async function saveToken(): Promise<void> {
  const token = await requestToken();
  await client.admin.notifications.pushRegisterApp({ token });
  localStorage.setItem(TOKEN_KEY, token);
}

export async function enableNativePush(): Promise<"on" | "denied"> {
  if ((await PushNotifications.requestPermissions()).receive !== "granted") return "denied";
  await saveToken();
  return "on";
}

export async function disableNativePush(): Promise<void> {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return;
  localStorage.removeItem(TOKEN_KEY);
  await PushNotifications.unregister().catch(() => undefined);
  await client.admin.notifications.pushUnsubscribe({ endpoint: endpointFor(token) }).catch(() => undefined);
}

/** Re-registers a phone that already opted in: the token can change, and signing other devices out removes it. */
export async function syncNativePush(): Promise<void> {
  if (localStorage.getItem(TOKEN_KEY) === null || !(await nativePushAvailable())) return;
  if ((await PushNotifications.checkPermissions()).receive === "granted") await saveToken();
}

/** A tap on an alert opens its page. Only paths inside this app are followed. */
export function openTappedAlerts(): void {
  if (!isNativeApp()) return;
  void PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
    const url = (notification.data as { url?: unknown } | undefined)?.url;
    if (typeof url === "string" && url.startsWith("/") && !url.startsWith("//")) window.location.assign(url);
  });
}

/** The phone's Google account picker. Null when the person closes it. */
export async function nativeGoogleIdToken(serverClientId: string): Promise<string | null> {
  try {
    return (await BsecNative.googleSignIn({ serverClientId })).idToken;
  } catch (err) {
    if ((err as { code?: string }).code === "CANCELLED") return null;
    throw err;
  }
}
