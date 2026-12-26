"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  Checkbox,
  Badge,
  Alert,
  AlertDescription,
  SimpleSelect,
} from "@bs/ui";
import { hasSubdivisions, matchRegion, postalLabel, postalRequired, regionLabel } from "@bs/domain/addresses";
import { countryName } from "@bs/contracts/countries";
import { PhoneField } from "@/components/forms/PhoneField.tsx";
import { useRegions } from "@/lib/use-regions.ts";
import { FLOATING_FIELD_CLASS, FloatingField } from "./FloatingField.tsx";

const SMALL_LABEL = "pointer-events-none absolute left-3 top-1.5 text-[11px] text-muted-foreground";

export interface SavedAddress {
  id: string;
  name: string;
  phone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  stateCode: string;
  pincode: string;
  country: string;
  type: string;
  isDefault: boolean;
}

interface FormState {
  country: string;
  name: string;
  phone: string;
  line1: string;
  line2: string;
  landmark: string;
  city: string;
  stateCode: string;
  pincode: string;
  type: string;
  isDefault: boolean;
}

const ADDRESS_TYPES = [
  { value: "home", label: "Home" },
  { value: "work", label: "Work" },
  { value: "other", label: "Other" },
];

const blank = (phone: string | null, country: string): FormState => ({
  country,
  name: "",
  phone: phone ?? "",
  line1: "",
  line2: "",
  landmark: "",
  city: "",
  stateCode: "",
  pincode: "",
  type: "home",
  isDefault: false,
});

/** The shopper's saved addresses: add, edit, make default, remove. */
export function AddressBook({ addresses, phone, countries = ["IN"] }: { addresses: SavedAddress[]; phone: string | null; countries?: string[] | undefined }) {
  const home = countries.includes("IN") ? "IN" : (countries[0] ?? "IN");
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<FormState>(() => blank(phone, home));
  const regions = useRegions(form.country);
  const listed = hasSubdivisions(form.country);
  // A saved address outside today's list keeps its country.
  const countryOptions = countries.includes(form.country) ? countries : [...countries, form.country];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open(a?: SavedAddress) {
    setError(null);
    setEditing(a ? a.id : "new");
    setForm(
      a
        ? {
            name: a.name,
            phone: a.phone,
            line1: a.line1,
            line2: a.line2 ?? "",
            landmark: a.landmark ?? "",
            city: a.city,
            stateCode: a.stateCode,
            pincode: a.pincode,
            country: a.country,
            type: a.type,
            isDefault: a.isDefault,
          }
        : blank(phone, home),
    );
  }

  async function call(url: string, method: string, body?: unknown) {
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const body = { ...form, line2: form.line2 || undefined, landmark: form.landmark || undefined };
      if (editing === "new") await call("/api/storefront/customer/addresses", "POST", body);
      else await call(`/api/storefront/customer/addresses/${editing}`, "PUT", body);
      setEditing(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the address");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setError(null);
    setBusy(true);
    try {
      await call(`/api/storefront/customer/addresses/${id}`, "DELETE");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the address");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5" data-testid="address-book">
      {addresses.length === 0 && editing === null ? (
        <p className="text-sm text-[var(--muted-foreground)]">You have no saved addresses yet.</p>
      ) : null}

      <ul className="space-y-3">
        {addresses.map((a) => (
          <li key={a.id} className="rounded-lg border border-[var(--border)] bg-[var(--muted)] p-4 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold text-[var(--foreground)] flex items-center gap-2">
                  <span>{a.name}</span>
                  {a.isDefault ? (
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                      Default
                    </Badge>
                  ) : null}
                </div>
                <div className="mt-1 text-xs text-[var(--muted-foreground)] leading-relaxed">
                  {[a.line1, a.line2, a.landmark].filter(Boolean).join(", ")}
                  <br />
                  {a.city}, {a.stateCode} {a.pincode}
                  <br />
                  {a.phone}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => open(a)}>
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => remove(a.id)}
                  disabled={busy}
                  className="text-[var(--destructive)] hover:text-[var(--destructive)] hover:bg-[var(--destructive-soft)]"
                >
                  Remove
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      {editing === null ? (
        <Button type="button" variant="secondary" size="md" onClick={() => open()}>
          Add an address
        </Button>
      ) : (
        <form onSubmit={save} className="space-y-4 border-t border-[var(--border)] pt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            {editing === "new" ? "New address" : "Edit address"}
          </h3>

          <div role="radiogroup" aria-label="Address type" className="flex flex-wrap gap-2">
            {ADDRESS_TYPES.map((t) => (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={form.type === t.value}
                onClick={() => setForm({ ...form, type: t.value })}
                className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                  form.type === t.value
                    ? "border-[var(--foreground)] bg-[var(--background)] text-[var(--foreground)]"
                    : "border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--background)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FloatingField id="addr-name" label="Recipient name" required maxLength={120} value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
            <PhoneField id="addr-phone" label="Phone *" required value={form.phone} onChange={(v) => setForm((f) => ({ ...f, phone: v }))} country={form.country} inputClassName={FLOATING_FIELD_CLASS} labelClassName={SMALL_LABEL} />
          </div>

          {countryOptions.length > 1 ? (
            <div className="grid gap-1.5">
              <label htmlFor="addr-country" className="text-xs text-muted-foreground">
                Country *
              </label>
              <SimpleSelect id="addr-country" value={form.country} onChange={(country) => country && setForm({ ...form, country, stateCode: "", pincode: "" })} options={countryOptions.map((c) => ({ value: c, label: countryName(c) }))} />
            </div>
          ) : null}
          <FloatingField id="addr-line1" label="Address line 1" required maxLength={200} value={form.line1} onChange={(v) => setForm({ ...form, line1: v })} />
          <FloatingField id="addr-line2" label="Apartment, suite (optional)" maxLength={200} value={form.line2} onChange={(v) => setForm({ ...form, line2: v })} />
          <FloatingField id="addr-landmark" label="Landmark (optional)" maxLength={200} value={form.landmark} onChange={(v) => setForm({ ...form, landmark: v })} />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FloatingField id="addr-city" label="City" required maxLength={80} value={form.city} onChange={(v) => setForm({ ...form, city: v })} />
            {listed ? (
              <div className="grid gap-1.5">
                <label htmlFor="addr-state" className="text-xs text-muted-foreground">
                  {regionLabel(form.country)} *
                </label>
                <SimpleSelect id="addr-state" value={regions ? matchRegion(form.country, regions, form.stateCode) : ""} onChange={(stateCode) => setForm((f) => ({ ...f, stateCode }))} placeholder={regions ? "Select" : "Loading"} options={(regions ?? []).map((r) => ({ value: r.code, label: r.name }))} />
              </div>
            ) : (
              <FloatingField id="addr-state" label={`${regionLabel(form.country)} (optional)`} maxLength={80} autoComplete="address-level1" value={form.stateCode} onChange={(v) => setForm({ ...form, stateCode: v })} />
            )}
            <FloatingField
              id="addr-pincode"
              label={`${form.country === "IN" ? "Pincode" : postalLabel(form.country)}${postalRequired(form.country) ? "" : " (optional)"}`}
              required={postalRequired(form.country)}
              autoComplete="postal-code"
              {...(form.country === "IN" ? { inputMode: "numeric" as const, pattern: "[1-9][0-9]{5}" } : {})}
              maxLength={form.country === "IN" ? 6 : 10}
              value={form.pincode}
              onChange={(v) => setForm({ ...form, pincode: form.country === "IN" ? v.replace(/\D/g, "") : v.toUpperCase() })}
            />
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <Checkbox
              id="addr-default"
              checked={form.isDefault}
              onCheckedChange={(checked) => setForm({ ...form, isDefault: checked === true })}
            />
            <label htmlFor="addr-default" className="text-xs text-[var(--muted-foreground)] cursor-pointer select-none">
              Make this my default address
            </label>
          </div>

          {error ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          ) : null}

          <div className="flex items-center gap-2.5 pt-2">
            <Button type="submit" size="md" disabled={busy} loading={busy}>
              {busy ? "Saving…" : "Save address"}
            </Button>
            <Button type="button" variant="ghost" size="md" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
