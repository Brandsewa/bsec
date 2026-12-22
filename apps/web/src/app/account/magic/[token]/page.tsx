"use client";

import React, { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, AlertDescription, AuthShell, Button } from "@bs/ui";

export default function MagicLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/storefront/customer/magic-link/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "This sign-in link is invalid or has expired");
      router.replace("/account");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed");
      setBusy(false);
    }
  }

  return (
    <AuthShell
      variant="store"
      brand={{ name: "Store" }}
      title="Finish signing in"
      description="Press the button to sign in on this device."
      footer={
        <Link href="/account/login" className="text-xs text-[var(--brand-ink)] hover:opacity-70 transition-opacity">
          Back to sign in
        </Link>
      }
    >
      <div className="space-y-4">
        {error ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button type="button" size="md" className="w-full" disabled={busy} loading={busy} onClick={() => void signIn()}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </div>
    </AuthShell>
  );
}
