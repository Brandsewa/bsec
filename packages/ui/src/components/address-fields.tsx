"use client";

/**
 * The one address field set and phone field for the admin apps (ADR-072). Country first; the state is a list where the
 * country has one, else a text box; labels and postal rules follow the country. Rules and data: `@bs/contracts/addresses`.
 */
import * as React from "react";
import { COUNTRY_CODES, countryName } from "@bs/contracts/countries";
import {
  PHONE_COUNTRIES,
  dialCodeFor,
  hasSubdivisions,
  joinPhone,
  knownRegions,
  loadRegions,
  matchRegion,
  phoneValueProblem,
  postalCodeProblem,
  postalLabel,
  postalRequired,
  regionLabel,
  splitPhone,
  type RegionOption,
} from "@bs/contracts/addresses";
import { Combobox } from "./combobox.tsx";
import { Field, FieldError, FieldLabel } from "./ui/field.tsx";
import { Input } from "./ui/input.tsx";
import { cn } from "../lib/cn.ts";

export function CountrySelect({ id, value, onChange, countries, disabled, className }: { id?: string; value: string; onChange: (code: string) => void; countries?: readonly string[]; disabled?: boolean; className?: string }) {
  const options = React.useMemo(
    () => (countries ?? COUNTRY_CODES).map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label)),
    [countries],
  );
  return (
    <Combobox
      {...(id ? { id } : {})}
      {...(disabled ? { disabled } : {})}
      className={cn("h-7 text-sm", className)}
      options={options}
      value={value}
      onChange={(v) => v && onChange(v)}
      placeholder="Select country"
      searchPlaceholder="Search countries"
    />
  );
}

/** The country's states or provinces; `null` while loading, `[]` when it has none. */
export function useRegions(country: string): readonly RegionOption[] | null {
  const [loaded, setLoaded] = React.useState<{ country: string; options: readonly RegionOption[] } | null>(null);
  const known = knownRegions(country);
  const needsLoad = !known && hasSubdivisions(country);
  React.useEffect(() => {
    if (!needsLoad) return;
    let live = true;
    void loadRegions(country).then((options) => {
      if (live) setLoaded({ country, options });
    });
    return () => {
      live = false;
    };
  }, [country, needsLoad]);
  if (known) return known;
  if (!needsLoad) return [];
  return loaded?.country === country ? loaded.options : null;
}

export function RegionField({ id, country, value, onChange, disabled }: { id: string; country: string; value: string; onChange: (state: string) => void; disabled?: boolean }) {
  const regions = useRegions(country);
  const list = hasSubdivisions(country);
  const selected = regions ? matchRegion(country, regions, value) : "";
  return (
    <Field>
      <FieldLabel htmlFor={id}>{regionLabel(country)}</FieldLabel>
      {list ? (
        <Combobox
          id={id}
          className="h-7 text-sm"
          disabled={disabled || !regions}
          options={(regions ?? []).map((r) => ({ value: r.code, label: r.name }))}
          value={selected}
          onChange={(v) => v && onChange(v)}
          // A saved value that is not in the list is still shown, so nothing is lost by opening the form.
          placeholder={value || (regions ? `Select ${regionLabel(country).toLowerCase()}` : "Loading")}
          searchPlaceholder="Search"
        />
      ) : (
        <Input id={id} value={value} disabled={disabled} autoComplete="address-level1" onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

const DIAL_OPTIONS = () =>
  PHONE_COUNTRIES.map((c) => ({ value: c, label: `${countryName(c)} +${dialCodeFor(c)}`, selectedLabel: `${c} +${dialCodeFor(c)}` })).sort((a, b) => a.label.localeCompare(b.label));
let dialOptions: ReturnType<typeof DIAL_OPTIONS> | undefined;

export interface PhoneInputProps {
  id: string;
  /** `+<dial><number>`, or an older value saved without the country code; "" when empty. */
  value: string;
  onChange: (value: string) => void;
  /** The country selected while the value carries none: the store's. */
  defaultCountry: string;
  disabled?: boolean;
  required?: boolean;
  autoComplete?: string;
  "aria-describedby"?: string;
}

/** A country code selector followed by the national number. */
export function PhoneInput({ id, value, onChange, defaultCountry, disabled, required, autoComplete = "tel-national", "aria-describedby": describedByProp, ...aria }: PhoneInputProps) {
  const [state, setState] = React.useState(() => ({ value, defaultCountry, ...splitPhone(value, defaultCountry) }));
  const [touched, setTouched] = React.useState(false);
  const [letterHint, setLetterHint] = React.useState(false);
  // A value set from outside (a saved record, a reset) replaces what is in the box; our own edits keep the typed text.
  // An empty box follows a changed country (the store or address country chosen above it).
  const current = state.value === value && (value !== "" || state.defaultCountry === defaultCountry) ? state : { value, defaultCountry, ...splitPhone(value, defaultCountry) };
  if (current !== state) setState(current);
  const emit = (country: string, national: string) => {
    const next = joinPhone(country, national);
    setState({ value: next, defaultCountry, country, national });
    onChange(next);
  };
  const phoneProblemText = current.national !== "" ? phoneValueProblem(value, current.country) : null;
  const errorText = letterHint ? "Use digits only." : touched ? phoneProblemText : null;
  const errorId = `${id}-error`;
  const describedBy = [describedByProp, errorText ? errorId : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        <Combobox
          ariaLabel="Country code"
          className="h-7 w-28 shrink-0 px-2 text-sm"
          {...(disabled ? { disabled } : {})}
          options={(dialOptions ??= DIAL_OPTIONS())}
          value={current.country}
          onChange={(c) => c && emit(c, current.national)}
          searchPlaceholder="Country or code"
        />
        <Input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete={autoComplete}
          value={current.national}
          disabled={disabled}
          required={required}
          data-invalid={Boolean(errorText) || undefined}
          aria-invalid={Boolean(errorText) || undefined}
          aria-describedby={describedBy}
          className="min-w-24 flex-1 user-invalid:border-destructive"
          onBlur={() => setTouched(true)}
          onChange={(e) => {
            const inputVal = e.target.value;
            const hasLetters = /[a-zA-Z]/.test(inputVal);
            setLetterHint(hasLetters);
            const raw = inputVal.replace(/[^\d+ ()-]/g, "");
            // A whole number pasted with its code moves the selector too.
            if (raw.startsWith("+") && raw.replace(/\D/g, "").length > 6) {
              const pasted = joinPhone(current.country, raw);
              setState({ value: pasted, defaultCountry, ...splitPhone(pasted, current.country) });
              onChange(pasted);
            } else emit(current.country, raw);
          }}
          {...aria}
        />
      </div>
      {errorText ? <FieldError id={errorId}>{errorText}</FieldError> : null}
    </div>
  );
}

export interface AddressValue {
  country: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
}

export const emptyAddress = (country: string): AddressValue => ({ country, line1: "", line2: "", city: "", state: "", postalCode: "" });

/** Why an address cannot be saved, or null. Same rules as the server. */
export function addressValueProblem(a: AddressValue): string | null {
  if (!a.line1.trim()) return "Enter the address";
  if (!a.city.trim()) return "Enter the city";
  if (hasSubdivisions(a.country) && !a.state.trim()) return `Choose the ${regionLabel(a.country).toLowerCase()}`;
  return postalCodeProblem(a.country, a.postalCode);
}

export function PostalField({ id, country, value, onChange, disabled }: { id: string; country: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [touched, setTouched] = React.useState(false);
  const problem = touched && value.trim() ? postalCodeProblem(country, value) : null;
  return (
    <Field>
      <FieldLabel htmlFor={id}>
        {postalLabel(country)}
        {postalRequired(country) ? "" : " (optional)"}
      </FieldLabel>
      <Input
        id={id}
        value={value}
        disabled={disabled}
        maxLength={country === "IN" ? 6 : 10}
        inputMode={country === "IN" || country === "US" ? "numeric" : "text"}
        autoComplete="postal-code"
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-error` : undefined}
        onBlur={() => setTouched(true)}
        onChange={(e) => onChange(country === "IN" ? e.target.value.replace(/\D/g, "") : e.target.value.toUpperCase())}
      />
      {problem ? <FieldError id={`${id}-error`}>{problem}</FieldError> : null}
    </Field>
  );
}

export function AddressFields({
  idPrefix,
  value,
  onChange,
  countries,
  disabled,
}: {
  idPrefix: string;
  value: AddressValue;
  onChange: (next: AddressValue) => void;
  countries?: readonly string[];
  disabled?: boolean;
}) {
  const set = (patch: Partial<AddressValue>) => onChange({ ...value, ...patch });
  const off = disabled ? { disabled } : {};
  return (
    <div className="grid gap-3">
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-country`}>Country</FieldLabel>
        {countries?.length === 1 ? (
          <div id={`${idPrefix}-country`} className="space-y-0.5 py-1 text-sm text-foreground">
            <p>{countryName(value.country)}</p>
            <p className="text-xs text-muted-foreground">Set when the store was created.</p>
          </div>
        ) : (
          /* The state and postal code belong to the old country, so they are cleared with it. */
          <CountrySelect id={`${idPrefix}-country`} value={value.country} onChange={(country) => country !== value.country && set({ country, state: "", postalCode: "" })} {...(countries ? { countries } : {})} {...off} />
        )}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-line1`}>Address line 1</FieldLabel>
        <Input id={`${idPrefix}-line1`} value={value.line1} autoComplete="address-line1" onChange={(e) => set({ line1: e.target.value })} {...off} />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-line2`}>Address line 2 (optional)</FieldLabel>
        <Input id={`${idPrefix}-line2`} value={value.line2} autoComplete="address-line2" onChange={(e) => set({ line2: e.target.value })} {...off} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-city`}>City</FieldLabel>
          <Input id={`${idPrefix}-city`} value={value.city} autoComplete="address-level2" onChange={(e) => set({ city: e.target.value })} {...off} />
        </Field>
        <RegionField id={`${idPrefix}-state`} country={value.country} value={value.state} onChange={(state) => set({ state })} {...off} />
        <PostalField id={`${idPrefix}-postal`} country={value.country} value={value.postalCode} onChange={(postalCode) => set({ postalCode })} {...off} />
      </div>
    </div>
  );
}
