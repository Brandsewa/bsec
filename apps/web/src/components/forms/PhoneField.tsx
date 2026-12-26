"use client";

/**
 * The storefront's one phone field (ADR-072): a country code selector, then the national number. The value is
 * `+<dial><number>`. Native controls, so autofill, the phone keypad and `:user-invalid` all work.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { PHONE_COUNTRIES, dialCodeFor, joinPhone, phoneProblem, splitPhone } from "@bs/domain/addresses";

const noChanges = () => () => undefined;

let names: Intl.DisplayNames | undefined;
const nameOf = (code: string) => (names ??= new Intl.DisplayNames(["en"], { type: "region" })).of(code) ?? code;

export interface PhoneFieldProps {
  id: string;
  label: string;
  /** Leave out, with `name`, for a form read with FormData. */
  value?: string | undefined;
  onChange?: ((value: string) => void) | undefined;
  /** Submitted as a hidden field holding the whole number. */
  name?: string | undefined;
  /** The country selected while there is no value: the one being shipped to, or the store's. */
  country?: string | undefined;
  /** Follow `country` when the shopper changes it (a delivery contact); the number must then suit it. */
  forDelivery?: boolean | undefined;
  required?: boolean | undefined;
  /** "shipping" or "billing", for autofill. */
  section?: "shipping" | "billing" | undefined;
  inputClassName: string;
  labelClassName: string;
  /** A merchant's own form colours and sizes. */
  inputStyle?: CSSProperties | undefined;
  labelStyle?: CSSProperties | undefined;
  /** Put the label above the two controls, for forms whose labels do not sit inside the box. */
  labelAbove?: boolean | undefined;
  /** Extra classes for the error line; it shows once the field is invalid after use. */
  errorText?: string | undefined;
}

export function PhoneField({ id, label, value, onChange, name, country = "IN", forDelivery, required, section, inputClassName, labelClassName, labelAbove, inputStyle, labelStyle, errorText }: PhoneFieldProps) {
  const [state, setState] = useState(() => ({ value: value ?? "", destination: country, ...splitPhone(value, country) }));
  // Adjusted during render: a value from outside (a saved address) replaces the text; a new destination moves an empty one.
  let current = state;
  if (value !== undefined && value !== state.value) current = { value, destination: country, ...splitPhone(value, country) };
  else if (country !== state.destination) {
    current = { ...state, destination: country, ...(forDelivery || !state.national ? { country, value: joinPhone(country, state.national) } : {}) };
  }
  if (current !== state) setState(current);

  const emit = (nextCountry: string, national: string) => {
    const next = joinPhone(nextCountry, national);
    setState({ value: next, destination: country, country: nextCountry, national });
    onChange?.(next);
  };

  // A new destination rewrote the number's country code: tell the form.
  useEffect(() => {
    if (value !== undefined && current.value !== value) onChange?.(current.value);
  }, [current.value, value, onChange]);

  // Country names come from the runtime, and the server's can differ from the browser's, so they are added after mount.
  // False for the server's render and the hydration that matches it, true from then on.
  const mounted = useSyncExternalStore(noChanges, () => true, () => false);
  const input = useRef<HTMLInputElement>(null);
  const problem = current.national ? phoneProblem(forDelivery ? country : current.country, current.value) : null;
  useEffect(() => {
    input.current?.setCustomValidity(problem ?? "");
  }, [problem]);

  const token = `${section ? `${section} ` : ""}tel-national`;
  return (
    <div className={labelAbove ? "grid gap-1.5" : undefined}>
      {labelAbove ? (
        <label htmlFor={id} className={labelClassName}>
          {label}
        </label>
      ) : null}
      <div className="flex gap-2">
        <div className="relative w-28 shrink-0">
          <select
            id={`${id}-code`}
            aria-label={`${label.replace(/\s*\*$/, "")}: country code`}
            autoComplete={`${section ? `${section} ` : ""}tel-country-code`}
            value={current.country}
            onChange={(e) => emit(e.target.value, current.national)}
            className={`${inputClassName} appearance-none pr-6`}
            style={inputStyle}
          >
            {PHONE_COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {/* The chosen one stays short, so the closed control never cuts a name in half. */}
                {mounted && c !== current.country ? `${c} +${dialCodeFor(c)} ${nameOf(c)}` : `${c} +${dialCodeFor(c)}`}
              </option>
            ))}
          </select>
          <svg aria-hidden className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
          </svg>
        </div>
        <div className="relative min-w-0 flex-1">
          <input
            ref={input}
            id={id}
            name={token}
            type="tel"
            inputMode="tel"
            autoComplete={token}
            required={required}
            maxLength={20}
            data-error={`${id}-error`}
            value={current.national}
            onChange={(e) => {
              const raw = e.target.value.replace(/[^\d+ ()-]/g, "");
              // A whole number pasted or autofilled with its code moves the selector too.
              if (raw.startsWith("+") && raw.replace(/\D/g, "").length > 6) {
                const whole = joinPhone(current.country, raw);
                setState({ value: whole, destination: country, ...splitPhone(whole, current.country) });
                onChange?.(whole);
              } else emit(current.country, raw);
            }}
            placeholder=" "
            className={inputClassName}
            style={inputStyle}
          />
          {labelAbove ? null : (
            <label htmlFor={id} className={labelClassName} style={labelStyle}>
              {label}
            </label>
          )}
          {/* A sibling of the input, so `:user-invalid ~ .bs-field-error` shows it. */}
          <p id={`${id}-error`} className="bs-field-error">
            <span aria-hidden="true">⚠ </span>
            {errorText ?? ((forDelivery ? country : current.country) === "IN" ? "Enter your 10-digit mobile number." : "Enter your phone number.")}
          </p>
        </div>
      </div>
      {name ? <input type="hidden" name={name} value={current.value} /> : null}
    </div>
  );
}
