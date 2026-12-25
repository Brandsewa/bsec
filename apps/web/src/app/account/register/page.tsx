"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { GoogleSignIn } from "@/components/account/GoogleSignIn.tsx";
import { AuthShell, Button, Field, FieldLabel, Input, Checkbox, Alert, AlertDescription } from "@bs/ui";
import { useUserInvalidAria } from "@/lib/user-invalid-aria.ts";

export default function RegisterPage() {
  const [name, setName] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  useUserInvalidAria(formRef);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [acceptsMarketing, setAcceptsMarketing] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registered, setRegistered] = useState(false);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);

    try {
      const res = await fetch("/api/storefront/customer/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim() || undefined,
          email: email.trim(),
          phone: phone.trim() || undefined,
          acceptsMarketing,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Registration failed. Please try again.");
      }

      setRegistered(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-testid="register-form">
      <AuthShell
        variant="store"
        icon="user"
        brand={{ name: "Store" }}
        title="Create account"
        description="Sign up to track orders, save multiple addresses, and checkout faster."
        footer={
          <span>
            Already have an account?{" "}
            <Link href="/account/login" className="font-semibold text-[var(--brand-ink)] hover:opacity-70 transition-opacity">
              Sign in
            </Link>
          </span>
        }
      >
        {registered ? (
          <div className="space-y-4">
            <Alert variant="default" className="border-[var(--brand)] bg-[var(--brand-soft)]">
              <AlertDescription className="text-xs text-[var(--foreground)]">
                An account setup link has been sent to <strong className="text-[var(--foreground)]">{email}</strong>. Please check your inbox and click the link to set your password and complete your registration.
              </AlertDescription>
            </Alert>
            <Button asChild size="md" className="w-full">
              <Link href="/account/login">Return to sign in</Link>
            </Button>
          </div>
        ) : (
          <form ref={formRef} onSubmit={handleRegister} className="space-y-4">
            {error ? (
              <Alert variant="destructive" role="alert">
                <AlertDescription className="text-xs">{error}</AlertDescription>
              </Alert>
            ) : null}

            <Field className="space-y-1.5">
              <FieldLabel htmlFor="register-name">Full name (optional)</FieldLabel>
              <Input
                id="register-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                placeholder="Your name"
                className="h-10 sm:h-9"
              />
            </Field>

            <Field className="space-y-1.5">
              <FieldLabel htmlFor="register-email">Email address</FieldLabel>
              <Input
                id="register-email"
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="you@example.com"
                data-error="register-email-error"
                className="h-10 sm:h-9"
              />
              <p id="register-email-error" className="bs-field-error">
                <span aria-hidden="true">⚠ </span>Enter an email address, like name@example.com.
              </p>
            </Field>

            <Field className="space-y-1.5">
              <FieldLabel htmlFor="register-phone">Phone number (optional)</FieldLabel>
              <Input
                id="register-phone"
                inputMode="numeric"
                pattern="[6-9][0-9]{9}"
                maxLength={10}
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                autoComplete="tel-national"
                placeholder="10-digit number"
                data-error="register-phone-error"
                className="h-10 sm:h-9"
              />
              <p id="register-phone-error" className="bs-field-error">
                <span aria-hidden="true">⚠ </span>Enter a 10-digit mobile number starting with 6, 7, 8 or 9.
              </p>
              <span className="block text-[11px] text-[var(--muted-foreground)]">Mandatory only at checkout for delivery.</span>
            </Field>

            <div className="flex items-start gap-2.5 pt-1">
              <Checkbox
                id="accepts-marketing"
                checked={acceptsMarketing}
                onCheckedChange={(checked) => setAcceptsMarketing(checked === true)}
                className="mt-0.5"
              />
              <label htmlFor="accepts-marketing" className="text-xs text-[var(--muted-foreground)] leading-snug cursor-pointer select-none">
                Email me about news, new arrivals and exclusive offers
              </label>
            </div>

            <Button type="submit" size="md" disabled={busy} loading={busy} className="w-full">
              {busy ? "Creating account…" : "Create account"}
            </Button>

            {/* Same Google sign-in: a new email creates the account, a known one signs in. One Tap stays on the sign-in page. */}
            <GoogleSignIn redirectTo="/" oneTap={false} text="signup_with" />
          </form>
        )}
      </AuthShell>
    </div>
  );
}
