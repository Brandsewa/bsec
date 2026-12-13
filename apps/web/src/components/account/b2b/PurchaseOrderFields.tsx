"use client";

import React, { useId } from "react";
import { inputClass } from "./shared.ts";

/** The purchase order's own fields (PO number, note, and a delivery address when the company has none on file). */
export function PurchaseOrderFields({ needsAddress }: { needsAddress: boolean }) {
  const baseId = useId();
  const field = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`${baseId}-${name}`} className="mb-1 block text-sm font-medium">{label}</label>
      <input id={`${baseId}-${name}`} name={name} className={inputClass} data-error={props.required ? `${baseId}-${name}-error` : undefined} {...props} />
      {props.required ? <p id={`${baseId}-${name}-error`} className="bs-field-error text-xs">{`Enter the ${label.toLowerCase()}`}</p> : null}
    </div>
  );
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {field("poNumber", "Your PO number (optional)", { maxLength: 60 })}
        {field("note", "Note to the seller (optional)", { maxLength: 2000 })}
      </div>
      {needsAddress ? (
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Deliver to</legend>
          {field("fullName", "Contact name", { required: true, autoComplete: "shipping name" })}
          {field("phone", "Phone", { required: true, type: "tel", autoComplete: "shipping tel" })}
          {field("addressLine1", "Address", { required: true, autoComplete: "shipping address-line1" })}
          {field("city", "City", { required: true, autoComplete: "shipping address-level2" })}
          {field("state", "State", { required: true, autoComplete: "shipping address-level1" })}
          {field("pincode", "PIN code", { required: true, inputMode: "numeric", autoComplete: "shipping postal-code" })}
        </fieldset>
      ) : null}
    </>
  );
}

/** The submit request body's share of those fields. */
export function purchaseOrderValues(form: HTMLFormElement, needsAddress: boolean) {
  const data = new FormData(form);
  const value = (name: string) => String(data.get(name) ?? "").trim();
  return {
    poNumber: value("poNumber") || undefined,
    note: value("note") || undefined,
    ...(needsAddress
      ? { shippingAddress: { fullName: value("fullName"), phone: value("phone"), addressLine1: value("addressLine1"), city: value("city"), state: value("state"), pincode: value("pincode"), country: "IN" } }
      : {}),
  };
}
