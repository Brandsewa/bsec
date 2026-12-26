"use client";

import { phoneValueProblem } from "@bs/domain/addresses";
import { PhoneField } from "@/components/forms/PhoneField.tsx";
import { useShopCountry } from "@/lib/shop-country.ts";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GoogleSignIn } from "./GoogleSignIn.tsx";
import { Button, Field, FieldLabel, Input, Alert, AlertDescription, Tabs, TabsList, TabsTrigger } from "@bs/ui";

export function LoginForm({ initialTab = "otp", redirectTo = "/account", phoneLogin = false, emailCode = false }: { initialTab?: "password" | "otp"; /** Where to go after signing in (a same-site path). */ redirectTo?: string; /** Sign in with a phone code. Off for now: the code step is not set up yet, so only email and password show. */ phoneLogin?: boolean; /** Offer "email me a sign-in code" (platform e-mail is on). */ emailCode?: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<"password" | "otp">(phoneLogin ? initialTab : "password");

  // Password login state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const shopCountry = useShopCountry();
  // OTP login state
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set once a code has been asked for: the next screen asks for it.
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [signInCode, setSignInCode] = useState("");
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function post(path: string, body: unknown) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
    return data;
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await post("/api/storefront/customer/login", { email: email.trim(), password });
      // /account/login is outside the account gate, so a bare refresh would leave the shopper on the form.
      router.replace(redirectTo);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid email or password");
      setBusy(false);
    }
  }

  async function sendSignInCode() {
    setError(null);
    if (!email.trim()) {
      setError("Enter your email address first, then ask for a code.");
      document.getElementById("login-email")?.focus();
      return;
    }
    setBusy(true);
    try {
      await post("/api/storefront/customer/email-code/request", { email: email.trim() });
      setCodeSentTo(email.trim());
      setSignInCode("");
      setWait(30);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the code");
    } finally {
      setBusy(false);
    }
  }

  async function submitSignInCode(value: string) {
    if (!codeSentTo || value.length !== 6 || busy) return;
    setError(null);
    setBusy(true);
    try {
      await post("/api/storefront/customer/email-code/verify", { email: codeSentTo, code: value });
      router.replace(redirectTo);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That code is wrong or has expired");
      setBusy(false);
    }
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await post("/api/storefront/customer/otp/request", { phone: phone.trim() });
      setStep("code");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the code");
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await post("/api/storefront/customer/otp/verify", { phone: phone.trim(), otp: otp.trim() });
      router.replace(redirectTo);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not verify the code");
      setBusy(false);
    }
  }

  return (
    <div className="w-full space-y-5" data-testid="login-form">
      {/* Tabs */}
      {phoneLogin ? (
      <Tabs
        value={tab}
        onValueChange={(val) => {
          setTab(val as "password" | "otp");
          setError(null);
        }}
        className="w-full"
      >
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="otp" className="text-xs">
            Phone Code
          </TabsTrigger>
          <TabsTrigger value="password" className="text-xs">
            Email & Password
          </TabsTrigger>
        </TabsList>
      </Tabs>
      ) : null}

      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      ) : null}

      {codeSentTo ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitSignInCode(signInCode);
          }}
          className="space-y-4"
        >
          <p role="status" className="text-xs text-[var(--muted-foreground)]">
            If {codeSentTo} has an account here, we have emailed it a 6 digit code. It works for 10 minutes.
          </p>
          <Field className="space-y-1.5">
            <FieldLabel htmlFor="login-email-code">6 digit code</FieldLabel>
            <Input
              id="login-email-code"
              required
              autoFocus
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={signInCode}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                setSignInCode(digits);
                if (digits.length === 6) void submitSignInCode(digits);
              }}
              className="h-12 text-center font-mono text-xl tracking-[0.35em]"
            />
          </Field>
          <Button type="submit" size="md" disabled={busy || signInCode.length !== 6} loading={busy} className="w-full">
            {busy ? "Checking…" : "Sign in"}
          </Button>
          <div className="flex items-center justify-between text-xs">
            <button type="button" className="rounded-sm text-[var(--brand-ink)] hover:opacity-70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60" disabled={busy || wait > 0} onClick={() => void sendSignInCode()}>
              {wait > 0 ? `Send again in ${wait}s` : "Send a new code"}
            </button>
            <button type="button" className="rounded-sm text-[var(--brand-ink)] hover:opacity-70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" onClick={() => { setCodeSentTo(null); setSignInCode(""); setError(null); }}>
              Use password instead
            </button>
          </div>
        </form>
      ) : tab === "password" ? (
        <form onSubmit={handlePasswordLogin} className="space-y-4">
          <Field className="space-y-1.5">
            <FieldLabel htmlFor="login-email">Email address</FieldLabel>
            <Input
              id="login-email"
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              placeholder="you@example.com"
              className="h-10 sm:h-9"
            />
          </Field>

          <Field className="space-y-1.5">
            <FieldLabel htmlFor="login-password">Password</FieldLabel>
            <div className="relative">
              <Input
                id="login-password"
                required
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                className="h-10 sm:h-9 pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {showPassword ? (
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                  </svg>
                ) : (
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                )}
              </button>
            </div>
            <div className="flex justify-end">
              <Link href="/account/forgot-password" className="rounded-sm text-xs text-[var(--brand-ink)] transition-opacity hover:opacity-70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
                Forgot password?
              </Link>
            </div>
          </Field>

          <Button type="submit" size="md" disabled={busy} loading={busy} className="w-full">
            {busy ? "Signing in…" : "Sign in"}
          </Button>

          {emailCode ? (
            <Button type="button" variant="outline" size="md" disabled={busy} className="w-full" onClick={() => void sendSignInCode()}>
              Email me a sign-in code
            </Button>
          ) : null}

          <p className="pt-1 text-center text-xs text-[var(--muted-foreground)]">
            Don&apos;t have an account?{" "}
            <Link href="/account/register" className="rounded-sm font-semibold text-[var(--brand-ink)] transition-opacity hover:opacity-70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
              Create account
            </Link>
          </p>
        </form>
      ) : step === "phone" ? (
        <form onSubmit={sendCode} className="space-y-4">
          <Field className="space-y-1.5">
            <PhoneField id="login-phone" label="Mobile number" required value={phone} onChange={setPhone} country={shopCountry} labelAbove labelClassName="text-sm font-medium" inputClassName="bs-field h-10 w-full rounded-md border border-input bg-background px-3 text-sm sm:h-9" />
          </Field>

          <Button type="submit" size="md" disabled={busy || !phone || phoneValueProblem(phone, shopCountry) !== null} loading={busy} className="w-full">
            {busy ? "Sending…" : "Send code"}
          </Button>

          <p className="pt-1 text-center text-xs text-[var(--muted-foreground)]">
            Don&apos;t have an account?{" "}
            <Link href="/account/register" className="rounded-sm font-semibold text-[var(--brand-ink)] transition-opacity hover:opacity-70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
              Create account
            </Link>
          </p>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-4">
          <p className="text-xs text-[var(--muted-foreground)]">
            Enter the 6-digit code sent to <strong className="text-[var(--foreground)]">{phone}</strong>.
          </p>
          <Field className="space-y-1.5">
            <FieldLabel htmlFor="login-otp">Verification code</FieldLabel>
            <Input
              id="login-otp"
              required
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
              autoComplete="one-time-code"
              placeholder="6-digit code"
              className="h-10 sm:h-9 tracking-widest font-mono text-center text-base"
            />
          </Field>

          <Button type="submit" size="md" disabled={busy || otp.length < 6} loading={busy} className="w-full">
            {busy ? "Checking…" : "Sign in"}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setStep("phone");
              setOtp("");
              setError(null);
            }}
            className="w-full text-xs"
          >
            Use a different number
          </Button>
        </form>
      )}
      <GoogleSignIn redirectTo="/" />
    </div>
  );
}
