import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BellRing, Share } from "lucide-react";
import { Button, Card, CardContent, toast } from "@bs/ui";
import { orpc } from "../../lib/orpc.ts";
import { enableNativePush, isNativeApp, nativePushAvailable, nativePushState } from "../../lib/native.ts";
import { currentSubscription, disablePush, enablePush, installPrompt, isIos, isStandalone, pushSupported } from "../../lib/push.ts";

/**
 * "Order alerts on this phone" (ADR-063): install the app, turn push on or off, send a test. Renders nothing when the
 * person's role receives no store alerts. Without push keys on the platform it says so: hiding it left an owner with no
 * way to tell why no alert arrived.
 */
export function PhoneAlertsCard({
  hideWhenOn = false,
  settingsLink = false,
  className,
}: {
  hideWhenOn?: boolean;
  /** Adds a button to My account, Notifications (not on that page itself). */
  settingsLink?: boolean;
  className?: string;
}) {
  const config = useQuery({ ...orpc.admin.notifications.pushConfig.queryOptions(), staleTime: 60_000, retry: false });
  const canInstall = useSyncExternalStore(installPrompt.subscribe, installPrompt.available, () => false);
  const [on, setOn] = useState<boolean | null>(null);
  const [denied, setDenied] = useState(() => pushSupported() && Notification.permission === "denied");
  const native = isNativeApp();
  const [nativeReady, setNativeReady] = useState(true);
  const supported = native ? nativeReady : pushSupported();
  const needsInstall = !native && isIos() && !isStandalone();

  useEffect(() => {
    let live = true;
    const readNative = async () => {
      const ready = await nativePushAvailable();
      const state = ready ? await nativePushState() : { on: false, denied: false };
      if (!live) return;
      setNativeReady(ready);
      setOn(state.on);
      setDenied(state.denied);
    };
    const read = () =>
      native
        ? void readNative()
        : void currentSubscription().then((s) => {
            if (!live) return;
            setOn(Boolean(s) && Notification.permission === "granted");
            setDenied(pushSupported() && Notification.permission === "denied");
          });
    read();
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", read);
    };
  }, [native]);

  const toggle = useMutation({
    mutationFn: async (next: boolean) => {
      if (!next) return disablePush().then(() => false);
      const result = native ? await enableNativePush() : await enablePush(config.data?.publicKey ?? "");
      setDenied(result === "denied");
      return result === "on";
    },
    onSuccess: setOn,
    onError: () => toast.error("Could not change alerts on this device. Please try again."),
  });
  const test = useMutation(
    orpc.admin.notifications.pushTest.mutationOptions({
      onSuccess: () => toast.success("Test alert sent. It can take a few seconds."),
      onError: () => toast.error("Could not send a test alert."),
    }),
  );

  if (!config.data?.eligible) return null;
  // Browsers need the web push keys, the Android app needs Firebase on the server.
  if (native ? !config.data.appPush : !config.data.publicKey) {
    return (
      <Card className={className}>
        <CardContent className="flex items-start gap-3">
          <BellRing aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Order alerts on this device</h2>
            <p className="text-sm text-muted-foreground max-md:text-[12px]">Phone alerts are not switched on for this platform yet. Email and in-app alerts still work.</p>
          </div>
        </CardContent>
      </Card>
    );
  }
  if (on === null || (hideWhenOn && on)) return null;

  return (
    <Card className={className}>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <BellRing aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Order alerts on this device</h2>
            <p className="text-sm text-muted-foreground max-md:text-[12px]">
              {on
                ? "On. You will be alerted when a new order arrives."
                : needsInstall
                  ? "On iPhone and iPad, first add this app to your Home Screen, then open it from there."
                  : !supported
                    ? native
                      ? "This copy of the app was built without alerts. Install a newer one."
                      : "This browser cannot show alerts. Try Chrome on Android, or Safari from the Home Screen on iPhone."
                    : denied
                      ? "Notifications are blocked. Allow them in your phone or browser settings, then reopen the app."
                      : "Get a notification when a new order arrives, even when the app is closed."}
            </p>
          </div>
        </div>
        {needsInstall ? (
          <p className="flex flex-wrap items-center gap-1 text-sm">
            In Safari, tap Share <Share aria-hidden className="size-4" /> then <strong>Add to Home Screen</strong>.
          </p>
        ) : null}
        {denied && !settingsLink ? (
          <ul className="list-disc pl-5 text-sm text-muted-foreground">
            <li>Android, installed app: phone Settings, Apps, Store Admin, Notifications.</li>
            <li>Chrome: the icon left of the address, Permissions, Notifications.</li>
            <li>iPhone: phone Settings, Notifications, Store Admin.</li>
          </ul>
        ) : null}
        <div className="flex flex-wrap gap-2 max-md:flex-col">
          {supported && !needsInstall && !denied ? (
            <Button className="min-h-11 max-md:w-full md:min-h-0" variant={on ? "outline" : "default"} disabled={toggle.isPending} onClick={() => toggle.mutate(!on)}>
              {on ? "Turn off alerts" : "Turn on alerts"}
            </Button>
          ) : null}
          {on ? (
            <Button className="min-h-11 max-md:w-full md:min-h-0" variant="outline" disabled={test.isPending} onClick={() => test.mutate(undefined)}>
              Send a test
            </Button>
          ) : null}
          {settingsLink ? (
            <Button className="min-h-11 max-md:w-full md:min-h-0" variant="outline" nativeButton={false} render={<Link to="/account" search={{ tab: "notifications" }} />}>
              Notification settings
            </Button>
          ) : null}
          {canInstall ? (
            <Button className="min-h-11 max-md:w-full md:min-h-0" variant="outline" onClick={() => void installPrompt.show()}>
              Install app
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
