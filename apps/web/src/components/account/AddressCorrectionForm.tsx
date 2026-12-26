"use client";

import React, { useState } from "react";
import { Button, Field, FieldLabel, Input, Alert, AlertDescription, SimpleSelect } from "@bs/ui";
import { hasSubdivisions, matchRegion, postalLabel, postalRequired, regionLabel } from "@bs/domain/addresses";
import { useRegions } from "@/lib/use-regions.ts";

export interface AddressFields {
  fullName: string;
  addressLine1: string;
  addressLine2?: string | undefined;
  city: string;
  state: string;
  pincode: string;
  country?: string | undefined;
}

/** Lets a shopper correct the delivery address of an order that has not shipped yet. */
export function AddressCorrectionForm({ token, initial }: { token: string; initial: AddressFields }) {
  const [form, setForm] = useState<AddressFields>({ ...initial, addressLine2: initial.addressLine2 ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const country = (initial.country ?? "IN").toUpperCase();
  const regions = useRegions(country);

  const set = (key: keyof AddressFields) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setSaved(false);
    setForm({ ...form, [key]: e.target.value });
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setBusy(true);
    try {
      const res = await fetch(`/api/storefront/address/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not update the address");
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the address");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="address-form">
      <Field className="space-y-1.5">
        <FieldLabel htmlFor="corr-name">Full name</FieldLabel>
        <Input
          id="corr-name"
          required
          maxLength={120}
          value={form.fullName}
          onChange={set("fullName")}
          autoComplete="name"
          className="h-10 sm:h-9"
        />
      </Field>

      <Field className="space-y-1.5">
        <FieldLabel htmlFor="corr-line1">Address</FieldLabel>
        <Input
          id="corr-line1"
          required
          maxLength={200}
          value={form.addressLine1}
          onChange={set("addressLine1")}
          autoComplete="address-line1"
          className="h-10 sm:h-9"
        />
      </Field>

      <Field className="space-y-1.5">
        <FieldLabel htmlFor="corr-line2">Apartment, landmark (optional)</FieldLabel>
        <Input
          id="corr-line2"
          maxLength={200}
          value={form.addressLine2 ?? ""}
          onChange={set("addressLine2")}
          autoComplete="address-line2"
          className="h-10 sm:h-9"
        />
      </Field>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field className="space-y-1.5">
          <FieldLabel htmlFor="corr-city">City</FieldLabel>
          <Input
            id="corr-city"
            required
            maxLength={80}
            value={form.city}
            onChange={set("city")}
            autoComplete="address-level2"
            className="h-10 sm:h-9"
          />
        </Field>

        <Field className="space-y-1.5">
          <FieldLabel htmlFor="corr-state">{regionLabel(country)}</FieldLabel>
          {hasSubdivisions(country) ? (
            <SimpleSelect id="corr-state" value={regions ? matchRegion(country, regions, form.state) : ""} onChange={(state) => { setSaved(false); setForm((f) => ({ ...f, state })); }} placeholder={regions ? "Select" : "Loading"} options={(regions ?? []).map((r) => ({ value: r.code, label: r.name }))} />
          ) : (
            <Input id="corr-state" maxLength={80} value={form.state} onChange={set("state")} autoComplete="address-level1" className="h-10 sm:h-9" />
          )}
        </Field>

        <Field className="space-y-1.5">
          <FieldLabel htmlFor="corr-pincode">{postalLabel(country)}</FieldLabel>
          <Input
            id="corr-pincode"
            required={postalRequired(country)}
            inputMode={country === "IN" ? "numeric" : "text"}
            pattern={country === "IN" ? "[1-9][0-9]{5}" : undefined}
            maxLength={country === "IN" ? 6 : 10}
            value={form.pincode}
            onChange={set("pincode")}
            autoComplete="postal-code"
            className="h-10 sm:h-9"
          />
        </Field>
      </div>

      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      ) : null}

      {saved ? (
        <Alert variant="default" className="border-[var(--brand)] bg-[var(--brand-soft)]" role="status">
          <AlertDescription className="text-xs text-[var(--foreground)]">
            Thanks, your delivery address is updated.
          </AlertDescription>
        </Alert>
      ) : null}

      <Button type="submit" size="md" disabled={busy} loading={busy}>
        {busy ? "Saving…" : "Update address"}
      </Button>
    </form>
  );
}
