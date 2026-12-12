"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TurnstileWidget } from "@/components/marketing/TurnstileWidget";
import { SimpleSelect, useTheme } from "@bs/ui";
import { loadGoogleScript } from "@/lib/google-identity.ts";
import { useUserInvalidAria } from "@/lib/user-invalid-aria.ts";
import { HomeRoot } from "@/components/marketing/home/HomeRoot.tsx";

/**
 * Account first, store second (docs/SIGNUP-FLOW-PLAN.md). Email, then sign in or create the account, then the owner's stores
 * or a brand new store with a placeholder name. Offer, payment and the one-question step slot in before the final redirect.
 */

type Screen = "email" | "signin" | "create" | "forgot" | "stores" | "about" | "creating";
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

function Steps({ screen }: { screen: Screen }) {
  const at = screen === "email" || screen === "signin" || screen === "create" || screen === "forgot" || screen === "stores" ? 1 : 2;
  return (
    <ol className="gs-steps" aria-label="Progress">
      <li aria-current={at === 1 ? "step" : undefined} className={at >= 1 ? "on" : ""}>Account</li>
      <li aria-current={at === 2 ? "step" : undefined} className={at >= 2 ? "on" : ""}>About your store</li>
    </ol>
  );
}

function GetStartedFlow() {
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
  const [promoStatus, setPromoStatus] = useState<{ checking?: boolean; valid?: boolean; message?: string } | null>(null);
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

  async function checkPromo(code: string) {
    const trimmed = code.trim();
    if (!trimmed) {
      setPromoStatus(null);
      return true;
    }
    setPromoStatus({ checking: true });
    try {
      const res = await postJson("/api/saas/promo/check", { code: trimmed, planCode: wantedPlan || null });
      const valid = Boolean(res.data.valid);
      setPromoStatus({ valid, message: typeof res.data.message === "string" ? res.data.message : "Could not check this code." });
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
      ...(wantedPlan ? { planCode: wantedPlan } : {}),
      ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
      slug,
      storeName: storeName.trim(),
      ...(leadId ? { leadId } : {}),
    });
    if (!res.ok) {
      setError(typeof res.data.error === "string" ? res.data.error : "We could not create your store. Please try again.");
      setScreen("about");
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
    <div className="gs-wrap">
      <aside className="gs-aside" aria-label="What you get">
        <p className="gs-eyebrow">Brand Sewa</p>
        <h1 className="gs-title">Your online store, live today.</h1>
        <ul className="gs-points">
          <li>Start with a free trial. No card needed to look around.</li>
          <li>Cash on delivery, UPI and cards for your customers.</li>
          <li>GST-ready invoices and shipping built for India.</li>
        </ul>
      </aside>

      <section className="gs-card" aria-live="polite">
        {screen !== "creating" ? <Steps screen={screen} /> : null}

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
              void (async () => {
                // A code that does not work stops the store from being created, so it is checked here, before anything is made.
                if (promoCode.trim() && !(await checkPromo(promoCode))) return;
                await createStore();
              })();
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
            <details className="gs-promo" open={Boolean(promoCode)}>
              <summary>Have a promo code?</summary>
              <input
                id="gs-promo"
                name="promo"
                type="text"
                aria-label="Promo code"
                autoComplete="off"
                maxLength={32}
                className="bm-input mt-2"
                value={promoCode}
                onChange={(e) => {
                  setPromoCode(e.target.value);
                  setPromoStatus(null);
                }}
                onBlur={() => void checkPromo(promoCode)}
              />
              {promoStatus ? (
                <p className="mt-1 text-xs" role="status" style={{ color: promoStatus.checking ? undefined : promoStatus.valid ? "var(--ok)" : "var(--bad)" }}>
                  {promoStatus.checking ? "Checking code..." : promoStatus.message}
                </p>
              ) : null}
            </details>
            <button type="submit" className="bm-pill w-full">Create my store</button>
            <p className="bm-dim text-center text-sm">
              <button type="button" className="gs-link" onClick={() => setScreen(owner && owner.stores.length > 0 ? "stores" : "email")}>Back</button>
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
      </section>
    </div>
  );
}

export default function GetStartedPage() {
  return (
    <HomeRoot>
      <header className="gs-top">
        <Link href="/" className="gs-brand">Brand Sewa</Link>
        <Link href="/pricing" className="gs-toplink">Pricing</Link>
      </header>
      <main id="main" className="gs-main">
        <Suspense fallback={<div className="bm-dim p-12 text-center">Loading...</div>}>
          <GetStartedFlow />
        </Suspense>
      </main>
      <style>{CSS}</style>
    </HomeRoot>
  );
}

const CSS = `
.gs-top{display:flex;justify-content:space-between;align-items:center;padding:1rem clamp(1rem,4vw,2.5rem)}
.gs-brand{font-weight:700;letter-spacing:.01em;color:inherit;text-decoration:none}
.gs-toplink{color:inherit;opacity:.7;font-size:.9rem}
.gs-main{min-height:calc(100svh - 4rem);display:grid;align-items:center;padding:1rem clamp(1rem,4vw,2.5rem) 3rem}
.gs-wrap{display:grid;gap:2.5rem;max-width:76rem;margin:0 auto;width:100%;grid-template-columns:1fr}
@media (min-width:56rem){.gs-wrap{grid-template-columns:2fr 3fr;align-items:center;gap:4rem}}
.gs-aside{order:2}
@media (min-width:56rem){.gs-aside{order:1}}
.gs-eyebrow{font-size:.8rem;letter-spacing:.14em;text-transform:uppercase;opacity:.6;margin:0 0 .75rem}
.gs-title{font-size:clamp(2rem,4.4vw,3.2rem);line-height:1.08;margin:0 0 1.25rem;font-weight:700}
.gs-points{list-style:none;padding:0;margin:0;display:grid;gap:.75rem;opacity:.85}
.gs-points li{padding-left:1.6rem;position:relative}
.gs-points li::before{content:"";position:absolute;left:0;top:.45em;width:.8rem;height:.8rem;border-radius:50%;background:var(--ok,#2a9d6b)}
.gs-card{order:1;border:1px solid color-mix(in srgb,currentColor 14%,transparent);border-radius:1.5rem;padding:clamp(1.5rem,5vw,2.5rem) clamp(1.25rem,5vw,2rem);background:color-mix(in srgb,currentColor 3%,transparent)}
@media (min-width:56rem){.gs-card{order:2;min-height:36rem;display:flex;flex-direction:column;justify-content:center;padding:3rem clamp(1.5rem,5vw,4rem)}}
.gs-card>*{max-width:30rem;margin-inline:auto}
.gs-steps{display:flex;gap:.5rem;list-style:none;padding:0;margin:0 0 2rem;font-size:.75rem}
.gs-steps li{flex:1;padding-top:.5rem;border-top:3px solid color-mix(in srgb,currentColor 15%,transparent);opacity:.6}
.gs-steps li.on{border-color:currentColor;opacity:1;font-weight:600}
.gs-h{font-size:1.5rem;font-weight:650;margin:0 0 .5rem;line-height:1.2}
.gs-form{display:grid;gap:1.75rem}
.gs-form>div>.bm-label,.gs-form>fieldset>legend{margin-bottom:.6rem;display:block}
.gs-form .bm-dim.text-xs{margin-top:.5rem}
.gs-google{display:flex;justify-content:center;min-height:2.75rem;color-scheme:light}
.gs-card [role=alert]{margin-bottom:1.5rem}
.gs-link{background:none;border:0;padding:0;color:inherit;text-decoration:underline;cursor:pointer;font:inherit}
.gs-notice{margin:0 0 1.5rem;padding:.7rem .9rem;border-radius:.7rem;font-size:.9rem;background:color-mix(in srgb,var(--ok,#2a9d6b) 14%,transparent)}
.gs-pw{position:relative}
.gs-pw .bm-input{padding-right:4rem}
.gs-show{position:absolute;inset-block:0;right:0;width:4rem;background:none;border:0;color:inherit;opacity:.7;cursor:pointer;font-size:.8rem}
.gs-stores{list-style:none;margin:0;padding:0;display:grid;gap:.5rem}
.gs-store{display:flex;align-items:center;gap:.8rem;width:100%;padding:.8rem;border-radius:.9rem;border:1px solid color-mix(in srgb,currentColor 14%,transparent);background:none;color:inherit;text-decoration:none;text-align:left;cursor:pointer;font:inherit}
.gs-store:hover,.gs-store:focus-visible{border-color:currentColor}
.gs-store span:nth-child(2){flex:1;display:grid}
.gs-store small{opacity:.65}
.gs-initial,.gs-plus{display:grid;place-items:center;width:2.4rem;height:2.4rem;border-radius:.7rem;background:color-mix(in srgb,currentColor 10%,transparent);font-weight:700;font-size:.85rem}
.gs-plus{border:1.5px dashed currentColor;background:none;font-size:1.3rem;font-weight:500}
.gs-badge{font-size:.72rem;padding:.2rem .55rem;border-radius:999px;background:color-mix(in srgb,currentColor 10%,transparent)}
.gs-active{background:color-mix(in srgb,var(--ok,#2a9d6b) 20%,transparent)}
.gs-inactive{background:color-mix(in srgb,var(--bad,#c0392b) 18%,transparent)}
.gs-slug{display:flex;align-items:center;gap:.25rem;padding:0}
.gs-slug-input{flex:1;min-width:0;background:transparent;border:0;outline:0;color:inherit;font:inherit;padding:.75rem 0 .75rem .9rem}
.gs-slug-suffix{padding-right:.9rem;white-space:nowrap}
.gs-slug:focus-within{outline:2px solid color-mix(in srgb,currentColor 40%,transparent);outline-offset:1px}
.gs-promo summary{cursor:pointer;font-size:.9rem;opacity:.8}
.gs-choices{border:0;padding:0;margin:0;display:grid;gap:.75rem}
.gs-choice{display:flex;align-items:center;gap:.9rem;padding:1rem;border-radius:.9rem;border:1px solid color-mix(in srgb,currentColor 14%,transparent);cursor:pointer}
.gs-choice.on{border-color:currentColor;background:color-mix(in srgb,currentColor 6%,transparent)}
.gs-choice input{width:1.1rem;height:1.1rem;accent-color:currentColor}
.gs-choice span{display:grid}
.gs-choice small{opacity:.65}
.gs-spin{width:2rem;height:2rem;margin:0 auto;border-radius:50%;border:3px solid color-mix(in srgb,currentColor 20%,transparent);border-top-color:currentColor;animation:gs-r .8s linear infinite}
@keyframes gs-r{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.gs-spin{animation:none}}
`;
