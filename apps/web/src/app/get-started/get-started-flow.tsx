"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TurnstileWidget } from "@/components/marketing/TurnstileWidget";
import { SimpleSelect, useTheme } from "@bs/ui";
import { loadGoogleScript } from "@/lib/google-identity.ts";
import { useUserInvalidAria } from "@/lib/user-invalid-aria.ts";

/**
 * Account first, store second (docs/SIGNUP-FLOW-PLAN.md). Email, then sign in or create the account, then the owner's stores
 * or a brand new store with a placeholder name. Offer, payment and the one-question step slot in before the final redirect.
 */

type Screen = "email" | "signin" | "create" | "forgot" | "stores" | "about" | "plan" | "creating";
interface PlanOption {
  code: string;
  name: string;
  priceMonthlyPaise: number;
  priceMonthlyUsdCents: number | null;
  tagline: string | null;
  badge: string | null;
  bullets: string[];
}
interface PromoStatus {
  checking?: boolean;
  valid?: boolean;
  message?: string;
  kind?: "percent_off" | "free_months" | "lifetime_free";
  percentOff?: number | null;
  durationMonths?: number;
}
interface TrialInfo {
  enabled: boolean;
  days: number;
}
interface CountryOption {
  iso2: string;
  name: string;
  defaultCurrency: string;
}
type StoreState = "active" | "trial" | "inactive";
interface OwnerStores {
  name: string;
  email: string;
  adminUrl: string;
  stores: Array<{ tenantId: string; name: string; slug: string; state: StoreState }>;
}

const STATE_LABEL: Record<StoreState, string> = { active: "Active", trial: "On trial", inactive: "Inactive" };

/** "Kolkata Looms" becomes "kolkata-looms": the address people type into the browser. While typing, a trailing hyphen is kept. */
function slugify(value: string, trim = true): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .slice(0, 30);
  return trim ? cleaned.replace(/^-|-$/g, "") : cleaned.replace(/^-/, "");
}

async function postJson(path: string, body: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const res = await fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

/** Whole-unit price for the plan cards: paise and cents are both hundredths. */
function formatPrice(minor: number, currency: "INR" | "USD"): string {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 100);
}

/** What the plan step promises: a free code replaces the trial; otherwise the trial (if it is on). */
function offerNote(trial: TrialInfo | null, promo: PromoStatus | null): { title: string; text: string; button: string } {
  const code = promo?.valid ? promo : null;
  if (code?.kind === "lifetime_free") {
    return { title: "Free for life", text: "Your code makes this store free on any plan. Nothing is ever charged.", button: "Create my free store" };
  }
  if (code && (code.kind === "free_months" || code.percentOff === 100)) {
    const n = code.durationMonths ?? 1;
    const span = `${n} month${n === 1 ? "" : "s"}`;
    return { title: `${span} free`, text: `Your code replaces the free trial: use everything free for ${span}. You will not be charged today. Before it ends, choose your plan and set up payment to stay open.`, button: `Start my ${span} free` };
  }
  if (trial && trial.enabled && trial.days > 0) {
    return { title: `${trial.days}-day free trial`, text: `You will not be charged today. Use everything free for ${trial.days} days. Before it ends, confirm your plan and you are charged only then. Cancel any time.`, button: "Start my free trial" };
  }
  return { title: "Nothing to pay today", text: "You will not be charged today. You pay for your plan when you activate your store. Cancel any time.", button: "Create my store" };
}

function Steps({ screen }: { screen: Screen }) {
  const at = screen === "email" || screen === "signin" || screen === "create" || screen === "forgot" || screen === "stores" ? 1 : screen === "about" ? 2 : 3;
  return (
    <ol className="gs-steps" aria-label="Progress">
      <li aria-current={at === 1 ? "step" : undefined} className={at >= 1 ? "on" : ""}>Account</li>
      <li aria-current={at === 2 ? "step" : undefined} className={at >= 2 ? "on" : ""}>About your store</li>
      <li aria-current={at === 3 ? "step" : undefined} className={at >= 3 ? "on" : ""}>Choose a plan</li>
    </ol>
  );
}

export function GetStartedFlow() {
  // Links from the pricing page, the home page address checker and campaigns: ?plan=, ?promo=, ?slug= and ?storeName=.
  const params = useSearchParams();
  const wantedPlan = params.get("plan") ?? "";
  const wantedSlug = params.get("slug") ?? "";
  const wantedName = params.get("storeName") ?? "";
  // The store's name and its free address (<address>.bcom.si). A link from the home page's address checker pre-fills both.
  const [storeName, setStoreName] = useState(wantedName);
  const [slug, setSlug] = useState(wantedSlug);
  const [slugTouched, setSlugTouched] = useState(Boolean(wantedSlug));
  const [slugStatus, setSlugStatus] = useState<{ available?: boolean; reason?: string } | null>(null);
  const [checkingSlug, setCheckingSlug] = useState(false);
  const [leadId, setLeadId] = useState<string | undefined>(undefined);
  const [promoCode, setPromoCode] = useState(params.get("promo") ?? "");
  const [promoStatus, setPromoStatus] = useState<PromoStatus | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [trial, setTrial] = useState<TrialInfo | null>(null);
  // The plan chosen on the last step. It decides which promo codes apply, so the code is entered and checked there.
  const [planCode, setPlanCode] = useState(wantedPlan);
  const [screen, setScreen] = useState<Screen>("email");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [owner, setOwner] = useState<OwnerStores | null>(null);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileNonce, setTurnstileNonce] = useState(0);
  const [googleOn, setGoogleOn] = useState(false);
  const [country, setCountry] = useState("IN");
  const [countries, setCountries] = useState<CountryOption[]>([{ iso2: "IN", name: "India", defaultCurrency: "INR" }]);
  const [sellsPhysical, setSellsPhysical] = useState(true);
  const [sellsDigital, setSellsDigital] = useState(false);
  const googleButtonRef = useRef<HTMLDivElement | null>(null);
  const { resolved: theme } = useTheme();
  const [resetSent, setResetSent] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  useUserInvalidAria(formRef);

  useEffect(() => {
    fetch("/api/saas/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { turnstileSiteKey?: string | null } | null) => setTurnstileSiteKey(cfg?.turnstileSiteKey ?? null))
      .catch(() => setTurnstileSiteKey(null));
  }, []);

  useEffect(() => {
    fetch("/api/saas/countries")
      .then((r) => (r.ok ? r.json() : null))
      .then((rows: CountryOption[] | null) => {
        if (rows && rows.length > 0) setCountries(rows);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    fetch("/api/saas/plans")
      .then((r) => (r.ok ? r.json() : null))
      .then((rows: PlanOption[] | null) => {
        if (!rows || rows.length === 0) return;
        setPlans(rows);
        // The plan from a pricing-page link, else the middle one (the usual pick), else the first.
        setPlanCode((cur) => (rows.some((p) => p.code === cur) ? cur : (rows.find((p) => p.code === "growth") ?? rows[0])?.code ?? ""));
      })
      .catch(() => undefined);
    fetch("/api/saas/trial")
      .then((r) => (r.ok ? r.json() : null))
      .then((t: TrialInfo | null) => setTrial(t))
      .catch(() => setTrial(null));
  }, []);

  // Someone who is already signed in skips straight to their stores.
  useEffect(() => {
    void loadOwner().then((o) => {
      if (o) void afterSignIn(o);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadOwner(): Promise<OwnerStores | null> {
    try {
      const res = await fetch("/api/saas/account/stores", { credentials: "include" });
      return res.ok ? ((await res.json()) as OwnerStores) : null;
    } catch {
      return null;
    }
  }

  /** Signed in: show the stores they have, or make the first one at once. */
  async function afterSignIn(known?: OwnerStores) {
    const o = known ?? (await loadOwner());
    if (!o) {
      setError("You are signed in, but we could not load your account. Please refresh the page.");
      return;
    }
    setOwner(o);
    setScreen(o.stores.length === 0 ? "about" : "stores");
  }

  function onNameChange(value: string) {
    setStoreName(value);
    if (!slugTouched) setSlug(slugify(value));
  }

  // Checks the address as it is typed (the same check the home page uses).
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (slug.length < 3) {
        setSlugStatus(null);
        setCheckingSlug(false);
        return;
      }
      setCheckingSlug(true);
      try {
        const res = await fetch(`/api/saas/subdomain/check?slug=${encodeURIComponent(slug)}`);
        setSlugStatus((await res.json()) as { available?: boolean; reason?: string });
      } catch {
        setSlugStatus({ available: false, reason: "Could not check this address. Try again." });
      } finally {
        setCheckingSlug(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [slug]);

  async function checkPromo(code: string, plan: string = planCode) {
    const trimmed = code.trim();
    if (!trimmed) {
      setPromoStatus(null);
      return true;
    }
    setPromoStatus({ checking: true });
    try {
      const res = await postJson("/api/saas/promo/check", { code: trimmed, planCode: plan || null });
      const valid = Boolean(res.data.valid);
      setPromoStatus({
        valid,
        message: typeof res.data.message === "string" ? res.data.message : "Could not check this code.",
        ...(valid ? (res.data as Pick<PromoStatus, "kind" | "percentOff" | "durationMonths">) : {}),
      });
      return valid;
    } catch {
      setPromoStatus({ valid: false, message: "Could not check this code. Try again." });
      return false;
    }
  }

  async function createStore(o: OwnerStores | null = owner) {
    setError(null);
    setScreen("creating");
    const res = await postJson("/api/saas/store/create", {
      country,
      sellsPhysical,
      sellsDigital,
      ...(planCode ? { planCode } : {}),
      ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
      slug,
      storeName: storeName.trim(),
      ...(leadId ? { leadId } : {}),
    });
    if (!res.ok) {
      const message = typeof res.data.error === "string" ? res.data.error : "We could not create your store. Please try again.";
      setError(message);
      setScreen(/promo/i.test(message) ? "plan" : "about");
      return;
    }
    const adminUrl = typeof res.data.adminUrl === "string" ? res.data.adminUrl : (o?.adminUrl ?? "");
    const target = new URL("/", adminUrl);
    target.searchParams.set("store", String(res.data.slug));
    window.location.assign(target);
  }

  async function onEmail(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await postJson("/api/saas/account/check", { email: email.trim() });
    setBusy(false);
    if (!res.ok) {
      setError(typeof res.data.error === "string" ? res.data.error : "Something went wrong. Please try again.");
      return;
    }
    setPassword("");
    // Remember the email as a signup lead (Super Admin > Signups) so an abandoned signup can be followed up. Never blocks the flow.
    void postJson("/api/saas/lead", { email: email.trim(), step: "started", source: "get-started", ...(wantedSlug ? { desiredSlug: wantedSlug } : {}) }).then((r) => {
      if (r.ok && typeof r.data.leadId === "string") setLeadId(r.data.leadId);
    });
    if (res.data.exists) {
      setNotice("You already have an account with this email. Sign in to continue.");
      setScreen("signin");
    } else {
      setScreen("create");
    }
  }

  async function signInWithPassword(addr: string, pw: string): Promise<boolean> {
    const res = await postJson("/api/auth/sign-in/email", { email: addr, password: pw });
    if (res.data.twoFactorRedirect) {
      setError("This account uses two-step verification. Sign in on the store admin to continue.");
      return false;
    }
    if (!res.ok) {
      setError(res.status === 429 ? "Too many attempts. Please wait a few minutes and try again." : "Incorrect email or password.");
      return false;
    }
    return true;
  }

  async function onSignIn(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const ok = await signInWithPassword(email.trim(), password);
    if (ok) await afterSignIn();
    setBusy(false);
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await postJson("/api/saas/account/create", { email: email.trim(), name: name.trim() || undefined, password, turnstileToken: turnstileToken ?? undefined });
    if (res.status === 409) {
      // The email got an account in the meantime (or the check was skipped): send them to sign in, never a dead end.
      setNotice("You already have an account with this email. Sign in to continue.");
      setScreen("signin");
      setBusy(false);
      return;
    }
    if (!res.ok) {
      setError(typeof res.data.error === "string" ? res.data.error : "We could not create your account. Please try again.");
      setTurnstileToken(null);
      setTurnstileNonce((n) => n + 1);
      setBusy(false);
      return;
    }
    const ok = await signInWithPassword(email.trim(), password);
    if (ok) await afterSignIn();
    setBusy(false);
  }

  // Google: one button for both. The ticket proves the email; an existing account just signs in, a new one is created first.
  useEffect(() => {
    if (screen !== "email" && screen !== "signin" && screen !== "create") return;
    let cancelled = false;
    (async () => {
      try {
        const cfg = (await fetch("/api/saas/google-signin").then((r) => (r.ok ? r.json() : null))) as { enabled?: boolean; clientId?: string | null; signupAllowed?: boolean } | null;
        if (cancelled || !cfg?.enabled || !cfg.signupAllowed || !cfg.clientId) return;
        const clientId = cfg.clientId;
        const { nonce } = (await fetch("/api/saas/google/nonce").then((r) => r.json())) as { nonce: string };
        await loadGoogleScript();
        if (cancelled || !googleButtonRef.current) return;
        setGoogleOn(true);
        window.google?.accounts.id.initialize({
          client_id: clientId,
          nonce,
          use_fedcm_for_prompt: true,
          callback: async (resp: { credential?: string }) => {
            if (!resp.credential) return;
            setBusy(true);
            setError(null);
            const verified = await postJson("/api/saas/google/verify", { idToken: resp.credential, nonce });
            if (!verified.ok || typeof verified.data.ticket !== "string") {
              setError(typeof verified.data.error === "string" ? verified.data.error : "Google could not be verified. Please try again.");
              setBusy(false);
              return;
            }
            const googleEmail = String(verified.data.email ?? "");
            const exists = await postJson("/api/saas/account/check", { email: googleEmail });
            if (exists.ok && !exists.data.exists) {
              const made = await postJson("/api/saas/account/create", { googleTicket: verified.data.ticket, email: googleEmail });
              if (!made.ok && made.status !== 409) {
                setError(typeof made.data.error === "string" ? made.data.error : "We could not create your account.");
                setBusy(false);
                return;
              }
            }
            const signed = await postJson("/api/auth/one-tap/callback", { idToken: resp.credential });
            if (!signed.ok) {
              setError("Google sign-in did not work. Use your email and password instead.");
              setBusy(false);
              return;
            }
            await afterSignIn();
            setBusy(false);
          },
        });
        window.google?.accounts.id.renderButton(googleButtonRef.current, { theme: theme === "dark" ? "filled_black" : "outline", size: "large", text: "continue_with", width: 320 });
      } catch {
        /* the email form always works */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [screen, theme]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Sends the reset link from this page (no trip to the admin app, which used to land a signed-in visitor on "No store access"). */
  async function onForgot(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await postJson("/api/auth/request-password-reset", { email: email.trim() });
    setBusy(false);
    if (res.status === 429) {
      setError("Too many attempts. Please wait a few minutes and try again.");
      return;
    }
    // Same answer whether or not the email has an account, so nobody can use this to find out who is registered.
    setResetSent(true);
  }

  const securityCheck =
    screen === "create" && turnstileSiteKey ? (
      <div className="flex justify-center">
        <TurnstileWidget key={turnstileNonce} siteKey={turnstileSiteKey} onToken={setTurnstileToken} onFailure={() => setError("The security check could not load. Refresh the page and try again.")} />
      </div>
    ) : null;

  return (
      <section className="gs-card" aria-live="polite">
        {error ? (
          <div className="bm-alert mb-4 p-3 text-sm" role="alert">
            {error}
          </div>
        ) : null}
        {notice && !error ? (
          <p className="gs-notice" role="status">
            {notice}
          </p>
        ) : null}

        {screen === "email" ? (
          <form ref={formRef} onSubmit={onEmail} className="gs-form" aria-labelledby="gs-h">
            <div>
              <h2 id="gs-h" className="gs-h">Create your account</h2>
              <p className="bm-dim text-sm">Enter your email. If you already have an account we will take you to sign in.</p>
            </div>
            <div>
              <label className="bm-label" htmlFor="gs-email">Email address</label>
              <input id="gs-email" name="email" type="email" autoComplete="username" spellCheck={false} enterKeyHint="next" required className="bm-input" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
            </div>
            <button type="submit" className="bm-pill w-full" disabled={busy}>{busy ? "Checking..." : "Continue with email"}</button>
            {googleOn ? <p className="bm-dim text-center text-xs">or continue with</p> : null}
            <div ref={googleButtonRef} className="gs-google" />
            <p className="bm-dim text-center text-sm">
              Already have an account?{" "}
              <button type="button" className="gs-link" onClick={() => { setError(null); setNotice(null); setScreen("signin"); }}>Sign in</button>
            </p>
          </form>
        ) : null}

        {screen === "signin" ? (
          <form ref={formRef} onSubmit={onSignIn} className="gs-form" aria-labelledby="gs-h">
            <div>
              <h2 id="gs-h" className="gs-h">Sign in</h2>
              <p className="bm-dim text-sm">Welcome back. Use the email and password of your Brand Sewa account.</p>
            </div>
            <div>
              <label className="bm-label" htmlFor="gs-email-si">Email address</label>
              <input id="gs-email-si" name="email" type="email" autoComplete="username" spellCheck={false} enterKeyHint="next" required className="bm-input" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <label className="bm-label" htmlFor="gs-password-si">Password</label>
              <div className="gs-pw">
                <input id="gs-password-si" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" enterKeyHint="done" required className="bm-input" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus={Boolean(email)} />
                <button type="button" className="gs-show" onClick={() => setShowPassword((v) => !v)} aria-pressed={showPassword}>{showPassword ? "Hide" : "Show"}</button>
              </div>
              <p className="mt-2 text-xs"><button type="button" className="gs-link" onClick={() => { setError(null); setNotice(null); setResetSent(false); setScreen("forgot"); }}>Forgot password?</button></p>
            </div>
            <button type="submit" className="bm-pill w-full" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
            {googleOn ? <p className="bm-dim text-center text-xs">or continue with</p> : null}
            <div ref={googleButtonRef} className="gs-google" />
            <p className="bm-dim text-center text-sm">
              New here?{" "}
              <button type="button" className="gs-link" onClick={() => { setError(null); setNotice(null); setScreen("email"); }}>Create account</button>
            </p>
          </form>
        ) : null}

        {screen === "create" ? (
          <form ref={formRef} onSubmit={onCreate} className="gs-form" aria-labelledby="gs-h">
            <div>
              <h2 id="gs-h" className="gs-h">Set up your account</h2>
              <p className="bm-dim text-sm">No account found for <strong>{email}</strong>. Add your name and a password to create one.</p>
            </div>
            <div>
              <label className="bm-label" htmlFor="gs-name">Your name</label>
              <input id="gs-name" name="name" type="text" autoComplete="name" enterKeyHint="next" required className="bm-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </div>
            <div>
              <label className="bm-label" htmlFor="gs-password">Password</label>
              <div className="gs-pw">
                <input id="gs-password" name="new-password" type={showPassword ? "text" : "password"} autoComplete="new-password" enterKeyHint="done" minLength={10} required className="bm-input" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" className="gs-show" onClick={() => setShowPassword((v) => !v)} aria-pressed={showPassword}>{showPassword ? "Hide" : "Show"}</button>
              </div>
              <p className="bm-dim mt-1 text-xs">At least 10 characters.</p>
            </div>
            {securityCheck}
            <button type="submit" className="bm-pill w-full" disabled={busy || (turnstileSiteKey !== null && !turnstileToken)}>{busy ? "Creating..." : "Create account"}</button>
            {googleOn ? <p className="bm-dim text-center text-xs">or sign up with</p> : null}
            <div ref={googleButtonRef} className="gs-google" />
            <p className="bm-dim text-center text-xs">
              By creating an account you agree to our <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy policy</Link>.
            </p>
            <p className="bm-dim text-center text-sm">
              <button type="button" className="gs-link" onClick={() => { setError(null); setScreen("email"); }}>Use a different email</button>
            </p>
          </form>
        ) : null}

        {screen === "forgot" ? (
          resetSent ? (
            <div className="gs-form" role="status">
              <div>
                <h2 className="gs-h">Check your email</h2>
                <p className="bm-dim text-sm">If an account exists for <strong>{email.trim()}</strong>, we have sent a link to reset the password. It expires in 1 hour.</p>
              </div>
              <p className="bm-dim text-sm">Signed up with Google? There is no password to reset: go back and choose Continue with Google.</p>
              <button type="button" className="bm-pill w-full" onClick={() => { setPassword(""); setScreen("signin"); }}>Back to sign in</button>
            </div>
          ) : (
            <form ref={formRef} onSubmit={onForgot} className="gs-form" aria-labelledby="gs-h">
              <div>
                <h2 id="gs-h" className="gs-h">Reset your password</h2>
                <p className="bm-dim text-sm">Enter your email and we will send you a link to choose a new password.</p>
              </div>
              <div>
                <label className="bm-label" htmlFor="gs-email-fp">Email address</label>
                <input id="gs-email-fp" name="email" type="email" autoComplete="username" spellCheck={false} enterKeyHint="send" required className="bm-input" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
              </div>
              <button type="submit" className="bm-pill w-full" disabled={busy || !email.trim()}>{busy ? "Sending..." : "Send reset link"}</button>
              <p className="bm-dim text-center text-sm">
                <button type="button" className="gs-link" onClick={() => { setError(null); setScreen("signin"); }}>Back to sign in</button>
              </p>
            </form>
          )
        ) : null}

        {screen === "stores" && owner ? (
          <div className="gs-form">
            <div>
              <h2 className="gs-h">Welcome back{owner.name ? `, ${owner.name.split(" ")[0]}` : ""}</h2>
              <p className="bm-dim text-sm">Choose a store or create a new one.</p>
            </div>
            <ul className="gs-stores">
              <li>
                <button type="button" className="gs-store gs-store-new" onClick={() => { setError(null); setScreen("about"); }}>
                  <span className="gs-plus" aria-hidden="true">+</span>
                  <span><strong>Create a new store</strong><small>Start another store on the same account</small></span>
                </button>
              </li>
              {owner.stores.map((s) => (
                <li key={s.tenantId}>
                  <a className="gs-store" href={`${owner.adminUrl}/?store=${encodeURIComponent(s.slug)}`}>
                    <span className="gs-initial" aria-hidden="true">{s.name.slice(0, 2).toUpperCase()}</span>
                    <span><strong>{s.name}</strong><small>{s.slug}.bcom.si</small></span>
                    <span className={`gs-badge gs-${s.state}`}>{STATE_LABEL[s.state]}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {screen === "about" ? (
          <form
            className="gs-form"
            aria-labelledby="gs-h"
            onSubmit={(e) => {
              e.preventDefault();
              if (!storeName.trim() || slug.length < 3 || !slugStatus?.available) {
                setError("Give your store a name and choose a free address.");
                return;
              }
              if (!sellsPhysical && !sellsDigital) {
                setError("Choose at least one: physical products or digital products.");
                return;
              }
              setError(null);
              setScreen("plan");
            }}
          >
            <div>
              <h2 id="gs-h" className="gs-h">Set up your store</h2>
              <p className="bm-dim text-sm">Name it, pick its address and tell us what you sell, so we can set up the right currency, shipping and tools. You can change all of it later.</p>
            </div>
            <div>
              <label className="bm-label" htmlFor="gs-store-name">Store name</label>
              <input id="gs-store-name" name="store-name" type="text" autoComplete="organization" enterKeyHint="next" required maxLength={80} placeholder="e.g. Kolkata Looms" className="bm-input" value={storeName} onChange={(e) => onNameChange(e.target.value)} autoFocus />
            </div>
            <div>
              <label className="bm-label" htmlFor="gs-slug">Store address</label>
              <div className="bm-input gs-slug">
                <input id="gs-slug" name="store-address" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" required minLength={3} maxLength={30} placeholder="kolkata-looms" className="gs-slug-input" value={slug} onChange={(e) => { setSlugTouched(true); setSlug(slugify(e.target.value, false)); }} aria-describedby="gs-slug-status" />
                <span className="bm-dim gs-slug-suffix">.bcom.si</span>
              </div>
              <p id="gs-slug-status" className="mt-2 text-xs font-medium" role="status">
                {checkingSlug ? (
                  <span className="bm-dim">Checking availability...</span>
                ) : slugStatus?.available ? (
                  <span style={{ color: "var(--ok)" }}>{slug}.bcom.si is available</span>
                ) : slugStatus ? (
                  <span style={{ color: "var(--bad)" }}>{slugStatus.reason || "This address is not available"}</span>
                ) : (
                  <span className="bm-dim">At least 3 characters: lowercase letters, numbers and hyphens. You can add your own domain later.</span>
                )}
              </p>
            </div>
            <fieldset className="gs-choices">
              <legend className="bm-label">What will you sell?</legend>
              <label className={`gs-choice ${sellsPhysical ? "on" : ""}`}>
                <input type="checkbox" checked={sellsPhysical} onChange={(e) => setSellsPhysical(e.target.checked)} />
                <span><strong>Physical products</strong><small>Things you pack and ship</small></span>
              </label>
              <label className={`gs-choice ${sellsDigital ? "on" : ""}`}>
                <input type="checkbox" checked={sellsDigital} onChange={(e) => setSellsDigital(e.target.checked)} />
                <span><strong>Digital products</strong><small>Downloads, files and courses</small></span>
              </label>
            </fieldset>
            <div>
              <label className="bm-label" id="gs-country-l">I am selling from</label>
              <SimpleSelect
                value={country}
                onChange={setCountry}
                options={countries.map((c) => ({ value: c.iso2, label: `${c.name} (${c.defaultCurrency})` }))}
              />
              <p className="bm-dim mt-1 text-xs">Sets your currency, timezone and first shipping zone.</p>
            </div>
            <button type="submit" className="bm-pill w-full">Continue</button>
            <p className="bm-dim text-center text-sm">
              <button type="button" className="gs-link" onClick={() => setScreen(owner && owner.stores.length > 0 ? "stores" : "email")}>Back</button>
            </p>
          </form>
        ) : null}

        {screen === "plan" ? (
          <form
            className="gs-form"
            aria-labelledby="gs-h"
            onSubmit={(e) => {
              e.preventDefault();
              if (!planCode) {
                setError("Choose a plan to continue.");
                return;
              }
              void (async () => {
                // A code that does not work for the chosen plan stops the store from being created, so it is checked before anything is made.
                if (promoCode.trim() && !(await checkPromo(promoCode, planCode))) return;
                await createStore();
              })();
            }}
          >
            <div>
              <h2 id="gs-h" className="gs-h">Choose your plan</h2>
              <p className="bm-dim text-sm">You can change your plan any time from your dashboard.</p>
            </div>
            <div className="gs-trial" role="status">
              <strong>{offerNote(trial, promoStatus).title}</strong>
              <span>{offerNote(trial, promoStatus).text}</span>
            </div>
            <fieldset className="gs-choices">
              <legend className="bm-label">Plan</legend>
              {plans.length === 0 ? <p className="bm-dim text-sm">Loading plans...</p> : null}
              {plans.map((pl) => {
                const price = country === "IN" || pl.priceMonthlyUsdCents === null ? formatPrice(pl.priceMonthlyPaise, "INR") : formatPrice(pl.priceMonthlyUsdCents, "USD");
                return (
                  <label key={pl.code} className={`gs-choice gs-plan ${planCode === pl.code ? "on" : ""}`}>
                    <input
                      type="radio"
                      name="plan"
                      value={pl.code}
                      checked={planCode === pl.code}
                      onChange={() => {
                        setPlanCode(pl.code);
                        // The same code may or may not apply to another plan, so it is checked again.
                        if (promoCode.trim()) void checkPromo(promoCode, pl.code);
                      }}
                    />
                    <span>
                      <strong>
                        {pl.name}
                        {pl.badge ? <em className="gs-badge-inline">{pl.badge}</em> : null}
                      </strong>
                      {pl.tagline ? <small>{pl.tagline}</small> : null}
                      {planCode === pl.code && pl.bullets.length > 0 ? (
                        <ul className="gs-plan-bullets">
                          {pl.bullets.slice(0, 4).map((b) => (
                            <li key={b}>{b}</li>
                          ))}
                        </ul>
                      ) : null}
                    </span>
                    <span className="gs-plan-price">{price}<small>/month</small></span>
                  </label>
                );
              })}
            </fieldset>
            <div>
              <label className="bm-label" htmlFor="gs-promo">Promo code (optional)</label>
              <div className="gs-promo-row">
                <input
                  id="gs-promo"
                  name="promo"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={32}
                  className="bm-input"
                  value={promoCode}
                  onChange={(e) => {
                    setPromoCode(e.target.value);
                    setPromoStatus(null);
                  }}
                  onKeyDown={(e) => {
                    // Enter applies the code instead of creating the store (and never fires while an Indic or CJK keyboard is composing).
                    if (e.key === "Enter" && !e.nativeEvent.isComposing && promoCode.trim()) {
                      e.preventDefault();
                      void checkPromo(promoCode);
                    }
                  }}
                  aria-describedby="gs-promo-status"
                />
                <button type="button" className="bm-outline" disabled={!promoCode.trim() || promoStatus?.checking} onClick={() => void checkPromo(promoCode)}>Apply</button>
              </div>
              <p id="gs-promo-status" className="mt-1 text-xs" role="status" style={{ color: promoStatus?.checking ? undefined : promoStatus?.valid ? "var(--ok)" : "var(--bad)" }}>
                {promoStatus ? (promoStatus.checking ? "Checking code..." : promoStatus.message) : ""}
              </p>
            </div>
            <button type="submit" className="bm-pill w-full" disabled={plans.length === 0}>
              {offerNote(trial, promoStatus).button}
            </button>
            <p className="bm-dim text-center text-sm">
              <button type="button" className="gs-link" onClick={() => { setError(null); setScreen("about"); }}>Back</button>
            </p>
          </form>
        ) : null}

        {screen === "creating" ? (
          <div className="py-10 text-center" role="status">
            <div className="gs-spin" aria-hidden="true" />
            <h2 className="gs-h mt-4">Setting up your store</h2>
            <p className="bm-dim text-sm">This takes a few seconds.</p>
          </div>
        ) : null}

        {screen !== "creating" ? <Steps screen={screen} /> : null}
      </section>
  );
}
