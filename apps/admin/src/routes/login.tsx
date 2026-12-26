import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { AuthCardSkeleton, Button, Field, FieldError, FieldGroup } from "@bs/ui";
import { FloatingInput, FloatingPassword } from "../components/floating-input.tsx";
import { SplitAuthShell } from "../components/split-auth-shell.tsx";
import { apiBase } from "../lib/config.ts";
import { fetchEmailCodeEnabled, requestEmailCode, signInWithEmailCode, fetchMe, signIn, verifyBackupCode, verifyTotp } from "../lib/auth.ts";
import { fetchGoogleSignin, signInWithGoogleInApp, startGoogleSignIn, startOneTap } from "../lib/google.ts";
import { isNativeApp } from "../lib/native.ts";
import googleMark from "../assets/google-g.svg";
import { safeReturnTo } from "../lib/return-to.ts";

function googleErrorMessage(search: string): string | null {
  const params = new URLSearchParams(search);
  if (!params.has("google_error") && !params.has("error")) return null;
  const code = params.get("error") ?? "";
  if (code === "signup_disabled" || code === "user_not_found") {
    return "No account was found for that Google email. Sign in with the email you registered with, or sign up first.";
  }
  if (code === "account_not_linked" || code === "unable_to_link_account") {
    return "This Google account could not be linked to your account. Sign in with your email and password.";
  }
  return `Google sign-in did not work${code ? ` (${code})` : ""}. Sign in with your email and password.`;
}

export const Route = createFileRoute("/login")({
  // Where to go after sign-in (for example the AI app authorize screen). Only a path inside this app is kept.
  validateSearch: (s: Record<string, unknown>): { returnTo?: string; store?: string } => {
    const returnTo = safeReturnTo(s.returnTo);
    return { ...(returnTo ? { returnTo } : {}), ...(typeof s.store === "string" ? { store: s.store } : {}) };
  },
  pendingComponent: () => (
    <div className="grid min-h-dvh place-items-center bg-canvas p-4">
      <AuthCardSkeleton />
    </div>
  ),
  beforeLoad: async ({ context, search }) => {
    const me = await context.queryClient.fetchQuery({ queryKey: ["me"], queryFn: fetchMe, staleTime: 0 }).catch(() => null);
    if (me) {
      if (search.returnTo) window.location.assign(search.returnTo);
      throw redirect({ to: "/" });
    }
  },
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const { returnTo } = Route.useSearch();
  /** After sign-in: back to where the user was heading, else the dashboard. */
  const afterSignIn = async () => {
    if (returnTo) {
      window.location.assign(returnTo);
      return;
    }
    await navigate({ to: "/" });
  };
  const { queryClient } = Route.useRouteContext();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(() => (typeof window !== "undefined" ? googleErrorMessage(window.location.search) : null));
  const [busy, setBusy] = useState(false);
  // Set once the password is accepted and the account has an authenticator: the next screen asks for the code.
  const [needCode, setNeedCode] = useState(false);
  const [useBackup, setUseBackup] = useState(false);
  const [code, setCode] = useState("");

  const { data: google } = useQuery({ queryKey: ["google-signin"], queryFn: fetchGoogleSignin, staleTime: 60_000 });
  const googleOn = Boolean(google?.enabled);
  const { data: codeOn } = useQuery({ queryKey: ["email-code"], queryFn: fetchEmailCodeEnabled, staleTime: 60_000 });
  // Set once a code has been asked for: the next screen asks for it.
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [emailCode, setEmailCode] = useState("");
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function sendEmailCode() {
    setError(null);
    if (!email.trim()) {
      setError("Enter your email first, then ask for a code.");
      document.getElementById("email")?.focus();
      return;
    }
    setBusy(true);
    const res = await requestEmailCode(email.trim());
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setCodeSentTo(email.trim());
    setEmailCode("");
    setWait(30);
  }

  async function submitEmailCode(value: string) {
    if (!codeSentTo || value.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    const res = await signInWithEmailCode(codeSentTo, value);
    if (!res.ok) {
      setError(res.message);
      setBusy(false);
      return;
    }
    queryClient.clear();
    await afterSignIn();
  }

  useEffect(() => {
    if (isNativeApp() || !google?.enabled || !google.oneTap || !google.clientId) return;
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    void startOneTap(google.clientId, () => {
      queryClient.clear();
      if (returnTo) window.location.assign(returnTo);
      else void navigate({ to: "/" });
    }).then((stop) => {
      if (cancelled) stop();
      else cleanup = stop;
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [google, navigate, queryClient, returnTo]);

  async function onGoogle() {
    setError(null);
    if (isNativeApp() && google?.clientId) {
      const result = await signInWithGoogleInApp(google.clientId);
      if (result === "ok") {
        queryClient.clear();
        await afterSignIn();
      } else if (result !== "cancelled") setError(result.message);
      return;
    }
    const res = await startGoogleSignIn(returnTo);
    if (res.message) setError(res.message);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await signIn(email.trim(), password);
    if (!res.ok) {
      if (res.twoFactorRequired) {
        setNeedCode(true);
        setBusy(false);
        return;
      }
      setError(res.message);
      setBusy(false);
      return;
    }
    queryClient.clear();
    await afterSignIn();
  }

  async function onSubmitCode(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await (useBackup ? verifyBackupCode(code.trim()) : verifyTotp(code.replace(/\s/g, "")));
    if (!res.ok) {
      setError(res.message);
      setBusy(false);
      return;
    }
    queryClient.clear();
    await afterSignIn();
  }

  if (needCode) {
    return (
      <SplitAuthShell>
        <form onSubmit={onSubmitCode} className="space-y-5">
          <FieldGroup>
            <h1 className="text-xl font-semibold">{useBackup ? "Use a backup code" : "Two-step verification"}</h1>
            <p className="text-sm text-muted-foreground">
              {useBackup ? "Enter one of the backup codes you saved when you turned on the authenticator. Each code works once." : "Enter the 6 digit code from your authenticator app."}
            </p>
            <Field>
              <FloatingInput
                id="code"
                label={useBackup ? "Backup code" : "6 digit code"}
                inputMode={useBackup ? "text" : "numeric"}
                autoComplete="one-time-code"
                required
                value={code}
                onChange={setCode}
              />
            </Field>
            {error ? <FieldError>{error}</FieldError> : null}
            <Button type="submit" size="lg" className="h-10 w-full" disabled={busy || !code.trim()} loading={busy}>
              {busy ? "Checking…" : "Verify"}
            </Button>
            <div className="flex items-center justify-between text-sm">
              <button type="button" className="text-muted-foreground hover:text-foreground hover:underline" onClick={() => { setUseBackup((v) => !v); setCode(""); setError(null); }}>
                {useBackup ? "Use the authenticator app" : "Use a backup code"}
              </button>
              <button type="button" className="text-muted-foreground hover:text-foreground hover:underline" onClick={() => { setNeedCode(false); setUseBackup(false); setCode(""); setPassword(""); setError(null); }}>
                Back to sign in
              </button>
            </div>
          </FieldGroup>
        </form>
      </SplitAuthShell>
    );
  }

  if (codeSentTo) {
    return (
      <SplitAuthShell>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitEmailCode(emailCode);
          }}
          className="space-y-5"
        >
          <FieldGroup>
            <h1 className="text-xl font-semibold">Enter your code</h1>
            <p role="status" className="text-sm text-muted-foreground">
              If {codeSentTo} has an account, we have emailed it a 6 digit code. It works for 10 minutes.
            </p>
            <Field>
              <FloatingInput
                id="email-code"
                label="6 digit code"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                value={emailCode}
                onChange={(v) => {
                  const digits = v.replace(/\D/g, "").slice(0, 6);
                  setEmailCode(digits);
                  if (digits.length === 6) void submitEmailCode(digits);
                }}
              />
            </Field>
            {error ? <FieldError>{error}</FieldError> : null}
            <Button type="submit" size="lg" className="h-10 w-full" disabled={busy || emailCode.length !== 6} loading={busy}>
              {busy ? "Checking…" : "Sign in"}
            </Button>
            <div className="flex items-center justify-between text-sm">
              <button type="button" className="text-muted-foreground hover:text-foreground hover:underline disabled:no-underline disabled:opacity-60" disabled={busy || wait > 0} onClick={() => void sendEmailCode()}>
                {wait > 0 ? `Send again in ${wait}s` : "Send a new code"}
              </button>
              <button type="button" className="text-muted-foreground hover:text-foreground hover:underline" onClick={() => { setCodeSentTo(null); setEmailCode(""); setError(null); }}>
                Use password instead
              </button>
            </div>
          </FieldGroup>
        </form>
      </SplitAuthShell>
    );
  }

  return (
    <SplitAuthShell title="Welcome back" description="Sign in to manage your store.">
      <form onSubmit={onSubmit} className="space-y-5">
        <FieldGroup>
          {googleOn ? (
            <>
              <Button type="button" variant="outline" size="lg" className="h-10 w-full" onClick={() => void onGoogle()}>
                <img src={googleMark} alt="" className="size-4" />
                Continue with Google
              </Button>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                or with email
                <span className="h-px flex-1 bg-border" />
              </div>
            </>
          ) : null}
          <Field>
            <FloatingInput id="email" label="Email" type="email" autoComplete="username" required value={email} onChange={setEmail} />
          </Field>
          <Field>
            <FloatingPassword id="password" label="Password" autoComplete="current-password" required value={password} onChange={setPassword} />
            <div className="flex justify-end">
              <Link to="/forgot-password" className="rounded-sm text-[13px] text-brand-ink hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
                Forgot password?
              </Link>
            </div>
          </Field>
          {error ? <FieldError>{error}</FieldError> : null}
          <Button type="submit" size="lg" className="h-10 w-full" disabled={busy || !email || !password} loading={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
          {codeOn ? (
            <Button type="button" variant="outline" size="lg" className="h-10 w-full" disabled={busy} onClick={() => void sendEmailCode()}>
              Email me a sign-in code
            </Button>
          ) : null}
          <p className="text-center text-[13px] text-muted-foreground">
            New here?{" "}
            <a href={`${apiBase()}/signup`} className="rounded-sm font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
              Create an account
            </a>
          </p>
        </FieldGroup>
      </form>
    </SplitAuthShell>
  );
}
