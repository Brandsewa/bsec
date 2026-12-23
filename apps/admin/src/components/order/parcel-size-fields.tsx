import { Field, FieldLabel, Input } from "@bs/ui";

export interface ParcelSize {
  weightGrams: string;
  lengthCm: string;
  breadthCm: string;
  heightCm: string;
}

const FIELDS = [
  ["weightGrams", "Weight (g)", 50_000],
  ["lengthCm", "Length (cm)", 200],
  ["breadthCm", "Width (cm)", 200],
  ["heightCm", "Height (cm)", 200],
] as const;

export const sizeNumbers = (s: ParcelSize) => ({
  weightGrams: Number(s.weightGrams),
  lengthCm: Number(s.lengthCm),
  breadthCm: Number(s.breadthCm),
  heightCm: Number(s.heightCm),
});

export function ParcelSizeFields({ idPrefix, size, onChange }: { idPrefix: string; size: ParcelSize; onChange: (next: ParcelSize) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {FIELDS.map(([key, label, max]) => (
        <Field key={key}>
          <FieldLabel htmlFor={`${idPrefix}-${key}`}>{label}</FieldLabel>
          <Input id={`${idPrefix}-${key}`} type="number" inputMode="numeric" min={1} max={max} step={1} required value={size[key]} onChange={(e) => onChange({ ...size, [key]: e.target.value })} />
        </Field>
      ))}
    </div>
  );
}
