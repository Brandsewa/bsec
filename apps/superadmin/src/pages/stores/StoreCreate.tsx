import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { Button, CopyableId, Input, Label, PageBreadcrumbs, PageContainer, PageHeader, SimpleSelect, buttonVariants, toast, PhoneInput } from "@bs/ui";
import { client, orpc } from "../../lib/orpc.ts";
import { messageOf } from "../../lib/errors.ts";
import { money } from "../../lib/format.ts";

const PLAN_CODES = ["starter", "growth", "pro"] as const;
type PlanCode = (typeof PLAN_CODES)[number];
type Start = "trial" | "active" | "comped";

const STARTS: { value: Start; label: string; hint: string }[] = [
  { value: "trial", label: "Trial", hint: "The owner gets the usual free trial, then chooses a plan and pays." },
  { value: "active", label: "Active, no trial", hint: "For a client you bill yourself. Nothing is charged." },
  { value: "comped", label: "Free, for partners or our own use", hint: "Nothing is charged." },
];

const slugOf = (text: string) =>
  text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

const EMPTY = { name: "", slug: "", email: "", ownerName: "", phone: "", domain: "" };

/** Creates a store for someone and gives them a one-time sign-in link. */
export function StoreCreate() {
  const queryClient = useQueryClient();
  const [f, setF] = useState(EMPTY);
  const [slugEdited, setSlugEdited] = useState(false);
  const [plan, setPlan] = useState<PlanCode>("growth");
  const [country, setCountry] = useState("IN");
  const [theme, setTheme] = useState("starter-minimal");
  const [start, setStart] = useState<Start>("trial");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ id: string; slug: string; name: string; email: string; inviteUrl: string; domainError: string | null } | null>(null);
  const plans = useQuery({ queryKey: ["platform", "plans"], queryFn: () => client.plans.list() });
  const countries = useQuery({ queryKey: ["platform", "countries"], queryFn: () => client.tenants.countries() });
  const selectedCountry = countries.data?.find((c) => c.iso2 === country);
  const themes = useQuery(orpc.templates.list.queryOptions());
  // The address is checked once typing stops; the create call checks it again.
  const slug = f.slug.replace(/^-+|-+$/g, "");
  const [checked, setChecked] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setChecked(slug), 400);
    return () => clearTimeout(t);
  }, [slug]);
  const address = useQuery({ queryKey: ["platform", "store-address", checked], queryFn: () => client.tenants.checkAddress({ slug: checked }), enabled: checked.length >= 3, staleTime: 10_000 });
  const addressState = slug.length >= 3 && checked === slug ? address.data : undefined;
  const set = (patch: Partial<typeof EMPTY>) => setF((prev) => ({ ...prev, ...patch }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const email = f.email.trim().toLowerCase();
      const res = await client.tenants.create({
        storeName: f.name.trim(),
        slug,
        clientEmail: email,
        clientName: f.ownerName.trim() || undefined,
        clientPhone: f.phone.trim() || undefined,
        country,
        planCode: plan,
        themeTemplate: theme,
        state: start,
        customDomain: f.domain.trim().toLowerCase() || undefined,
      });
      setMade({ id: res.tenantId, slug: res.slug, name: f.name.trim(), email, inviteUrl: res.inviteUrl, domainError: res.customDomain?.error ?? null });
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    } catch (err) {
      setError(messageOf(err, "Could not create the store"));
    } finally {
      setBusy(false);
    }
  }
  async function newLink() {
    if (!made) return;
    setBusy(true);
    try {
      const res = await client.tenants.resendOwnerInvite({ id: made.id, email: made.email });
      setMade({ ...made, inviteUrl: res.inviteUrl });
      toast.success("New link made. The old one no longer works.");
    } catch (err) {
      toast.error(messageOf(err, "Could not make a new link"));
    } finally {
      setBusy(false);
    }
  }

  const themeOptions = (themes.data ?? []).filter((t) => t.status === "published").map((t) => ({ value: t.code, label: t.name }));

  return (
    <PageContainer size="small">
      <PageBreadcrumbs items={[{ label: "Stores", href: "/stores" }, { label: "Create store" }]} />
      <PageHeader title="Create store" description="Sets up a store with a theme and gives you a link for its owner to sign in." />
      {made ? (
        <section className="grid gap-5 rounded-(--radius-card) border border-border-soft bg-card p-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
            <div>
              <h2 className="text-base font-semibold text-foreground">{made.name} is ready</h2>
              <p className="text-sm text-muted-foreground">{made.slug}.bcom.si</p>
            </div>
          </div>
          {made.domainError ? (
            <p role="alert" className="text-sm text-warning">
              The custom domain was not added: {made.domainError}
            </p>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor="invite-link">Sign-in link for {made.email}</Label>
            <div className="flex items-center gap-2">
              <Input id="invite-link" readOnly value={made.inviteUrl} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
              <CopyableId value={made.inviteUrl} label="Copy link" iconOnly />
            </div>
            <p className="text-sm text-muted-foreground">It works once and for 7 days. Send it to the owner if they do not get the email. They choose their own password.</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void newLink()}>
              <RefreshCw aria-hidden /> Make a new link
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className="bg-card"
                onClick={() => {
                  setMade(null);
                  setF(EMPTY);
                  setSlugEdited(false);
                }}
              >
                Create another
              </Button>
              <Link to={"/stores/$id" as never} params={{ id: made.id } as never} className={buttonVariants({ size: "sm" })}>
                Open store
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="grid gap-6 rounded-(--radius-card) border border-border-soft bg-card p-5">
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold text-foreground">Store</legend>
            <div className="grid content-start gap-1.5">
              <Label htmlFor="store-name">Store name</Label>
              <Input id="store-name" required autoComplete="off" value={f.name} onChange={(e) => set({ name: e.target.value, ...(slugEdited ? {} : { slug: slugOf(e.target.value) }) })} />
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor="store-slug">Free address</Label>
              <div className="flex items-center gap-1.5">
                <Input
                  id="store-slug"
                  required
                  minLength={3}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-describedby="store-slug-state"
                  value={f.slug}
                  onChange={(e) => {
                    setSlugEdited(true);
                    set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 40) });
                  }}
                />
                <span className="shrink-0 text-sm text-muted-foreground">.bcom.si</span>
              </div>
              <p id="store-slug-state" role="status" className={`min-h-4 text-xs ${addressState && !addressState.available ? "text-destructive" : "text-muted-foreground"}`}>
                {addressState ? (addressState.available ? "This address is free." : (addressState.reason ?? "This address is taken.")) : ""}
              </p>
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor="store-domain">Custom domain (optional)</Label>
              <Input id="store-domain" autoComplete="off" autoCapitalize="none" spellCheck={false} inputMode="url" value={f.domain} onChange={(e) => set({ domain: e.target.value })} placeholder="shop.example.in" />
              <p className="text-xs text-muted-foreground">The owner can also connect one later.</p>
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor="store-country">Country</Label>
              <SimpleSelect
                id="store-country"
                ariaLabel="Country"
                value={country}
                onChange={setCountry}
                options={(countries.data?.length
                  ? countries.data
                  : [
                      { iso2: "IN", name: "India", defaultCurrency: "INR", defaultTimezone: "Asia/Kolkata" },
                      { iso2: "US", name: "United States", defaultCurrency: "USD", defaultTimezone: "America/New_York" },
                      { iso2: "CA", name: "Canada", defaultCurrency: "CAD", defaultTimezone: "America/Toronto" },
                    ]
                ).map((c) => ({ value: c.iso2, label: `${c.name} (${c.defaultCurrency})` }))}
              />
              <p className="text-xs text-muted-foreground">
                Currency: {selectedCountry?.defaultCurrency ?? (country === "US" ? "USD" : country === "CA" ? "CAD" : "INR")}. This cannot be changed later.
              </p>
            </div>
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold text-foreground">Owner</legend>
            <div className="grid content-start gap-1.5">
              <Label htmlFor="owner-email">Email</Label>
              <Input id="owner-email" type="email" required autoComplete="off" value={f.email} onChange={(e) => set({ email: e.target.value })} />
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor="owner-name">Name (optional)</Label>
              <Input id="owner-name" autoComplete="off" value={f.ownerName} onChange={(e) => set({ ownerName: e.target.value })} />
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor="owner-phone">Phone (optional)</Label>
              <PhoneInput id="owner-phone" autoComplete="off" value={f.phone} onChange={(phone) => set({ phone })} defaultCountry={country} />
            </div>
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold text-foreground">Plan and theme</legend>
            <div className="grid content-start gap-1.5">
              <span className="text-sm font-medium">Plan</span>
              <SimpleSelect
                ariaLabel="Plan"
                value={plan}
                onChange={(v) => setPlan(v as PlanCode)}
                options={PLAN_CODES.map((c) => {
                  const p = plans.data?.find((x) => x.code === c);
                  return { value: c, label: p ? `${p.name}, ${money(p.priceMonthlyPaise, "INR")} a month` : c.charAt(0).toUpperCase() + c.slice(1) };
                })}
              />
            </div>
            <div className="grid content-start gap-1.5">
              <span className="text-sm font-medium">Starts as</span>
              <SimpleSelect ariaLabel="Starts as" value={start} onChange={(v) => setStart(v as Start)} options={STARTS.map(({ value, label }) => ({ value, label }))} />
              <p className="text-xs text-muted-foreground">{STARTS.find((s) => s.value === start)?.hint}</p>
            </div>
            <div className="grid content-start gap-1.5">
              <span className="text-sm font-medium">Theme</span>
              <SimpleSelect ariaLabel="Theme" value={theme} onChange={setTheme} options={themeOptions.length ? themeOptions : [{ value: "starter-minimal", label: "Starter Minimal" }]} />
            </div>
          </fieldset>
          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}
          <div>
            <Button size="sm" type="submit" disabled={busy || Boolean(addressState && !addressState.available)}>
              {busy ? "Creating…" : "Create store"}
            </Button>
          </div>
        </form>
      )}
    </PageContainer>
  );
}
