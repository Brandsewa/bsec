"use client";

import React, { useState } from "react";
import { Alert, AlertDescription, Button } from "@bs/ui";

/** Confirms opting out of cart reminders: nothing changes until the shopper presses the button. */
export function StopRemindersButton({ token, alreadyDone }: { token: string; alreadyDone: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | "done">(alreadyDone ? "done" : "idle");
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setError(null);
    setState("busy");
    try {
      const res = await fetch(`/api/storefront/cart/reminders/${encodeURIComponent(token)}`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not stop the reminders right now");
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not stop the reminders right now");
      setState("idle");
    }
  }

  if (state === "done") {
    return (
      <p role="status" className="text-sm text-foreground" data-testid="cart-reminders-stopped">
        Done. You will not get cart reminders from this store. Emails about your orders will still reach you.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="button" size="md" onClick={confirm} disabled={state === "busy"} loading={state === "busy"}>
        {state === "busy" ? "Stopping…" : "Stop reminders"}
      </Button>
    </div>
  );
}
