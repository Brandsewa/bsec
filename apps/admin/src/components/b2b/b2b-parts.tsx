import { useId, type ReactNode } from "react";
import { Badge, Button, Field, FieldLabel, Input, AddressFields as StreetFields, PhoneInput } from "@bs/ui";
import type { B2bAddressData, B2bStage } from "@bs/contracts";

export const STAGE_LABEL: Record<B2bStage, string> = {
  draft: "Draft",
  po_submitted: "New purchase order",
  so_sent: "Waiting for buyer",
  change_requested: "Change asked",
  expired: "Expired",
  declined: "Declined",
  cancelled: "Cancelled",
  confirmed: "Placed",
  dispatched: "Dispatched",
  delivered: "Delivered",
  closed: "Closed",
};

const TONE: Record<B2bStage, "default" | "secondary" | "destructive" | "outline" | "success" | "warning"> = {
  draft: "outline",
  po_submitted: "warning",
  so_sent: "secondary",
  change_requested: "warning",
  expired: "outline",
  declined: "destructive",
  cancelled: "outline",
  confirmed: "secondary",
  dispatched: "secondary",
  delivered: "secondary",
  closed: "success",
};

export function StageBadge({ stage }: { stage: B2bStage }) {
  return <Badge variant={TONE[stage]}>{STAGE_LABEL[stage]}</Badge>;
}

/** "12.50" to 1250; blank or nonsense gives null. */
export function toMinor(value: string): number | null {
  const cleaned = value.replaceAll(",", "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

export const fromMinor = (minor: number | null | undefined) => (minor == null ? "" : String(minor / 100));

export const toCount = (value: string): number | null => (/^\d+$/.test(value.trim()) ? Number(value.trim()) : null);

export function LabeledInput({ label, value, onChange, hint, ...props }: { label: string; value: string; onChange: (v: string) => void; hint?: ReactNode } & Omit<React.ComponentProps<typeof Input>, "value" | "onChange">) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} {...props} />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </Field>
  );
}

export type AddressDraft = Record<"companyName" | "fullName" | "phone" | "addressLine1" | "addressLine2" | "city" | "state" | "pincode" | "country", string>;

export function addressDraft(a: B2bAddressData | null | undefined, storeCountry: string): AddressDraft {
  const empty: AddressDraft = { companyName: "", fullName: "", phone: "", addressLine1: "", addressLine2: "", city: "", state: "", pincode: "", country: storeCountry };
  const saved = Object.fromEntries(Object.entries(a ?? {}).map(([k, v]) => [k, v ?? ""])) as Partial<AddressDraft>;
  // Older rows may hold a country name or nothing; only an ISO code picks the country.
  const country = saved.country?.length === 2 ? saved.country.toUpperCase() : storeCountry;
  return { ...empty, ...saved, country };
}

/** null when nothing was typed; a partly filled address is returned so the server can say what is missing. */
export function addressValue(d: AddressDraft): B2bAddressData | null {
  const { addressLine2, companyName, country, ...rest } = d;
  if ([addressLine2, companyName, ...Object.values(rest)].every((v) => !v.trim())) return null;
  return { ...rest, ...(addressLine2.trim() ? { addressLine2 } : {}), ...(companyName.trim() ? { companyName } : {}), country };
}

export function AddressFields({ value, onChange }: { value: AddressDraft; onChange: (v: AddressDraft) => void }) {
  const set = (key: keyof AddressDraft) => (v: string) => onChange({ ...value, [key]: v });
  const id = useId();
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <LabeledInput label="Business name (optional)" autoComplete="organization" value={value.companyName} onChange={set("companyName")} />
        <LabeledInput label="Contact name" autoComplete="name" value={value.fullName} onChange={set("fullName")} />
        <Field>
          <FieldLabel htmlFor={`${id}-phone`}>Phone</FieldLabel>
          <PhoneInput id={`${id}-phone`} value={value.phone} onChange={set("phone")} defaultCountry={value.country} />
        </Field>
      </div>
      <StreetFields
        idPrefix={id}
        value={{ country: value.country, line1: value.addressLine1, line2: value.addressLine2, city: value.city, state: value.state, postalCode: value.pincode }}
        onChange={(v) => onChange({ ...value, country: v.country, addressLine1: v.line1, addressLine2: v.line2, city: v.city, state: v.state, pincode: v.postalCode })}
      />
    </div>
  );
}

/** Previous and next for lists with a fixed page size. */
export function Pager({ page, pageSize, total, onPage, alwaysShow = false }: { page: number; pageSize: number; total: number; onPage: (page: number) => void; /** Show the count and buttons even when everything fits on one page. */ alwaysShow?: boolean }) {
  if (total <= pageSize && !alwaysShow) return null;
  if (total === 0) return null;
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
      <p aria-live="polite">{`${(page - 1) * pageSize + 1} to ${Math.min(total, page * pageSize)} of ${total}`}</p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button variant="outline" size="sm" disabled={page * pageSize >= total} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

/** A value the screen's own state guarantees. */
export function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("B2B: expected a value");
  return value;
}
