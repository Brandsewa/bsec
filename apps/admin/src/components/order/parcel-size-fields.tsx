import { Plus, Trash2 } from "lucide-react";
import { Button, Field, FieldLabel, Input } from "@bs/ui";
import { MAX_PARCEL_BOXES } from "@bs/contracts";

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

export const sizeStrings = (s: { weightGrams: number; lengthCm: number; breadthCm: number; heightCm: number }): ParcelSize => ({
  weightGrams: String(s.weightGrams),
  lengthCm: String(s.lengthCm),
  breadthCm: String(s.breadthCm),
  heightCm: String(s.heightCm),
});

/** The first box plus any others, in the shape the courier calls take. */
export const parcelInput = (first: ParcelSize, extra: ParcelSize[]) => ({ ...sizeNumbers(first), extraBoxes: extra.map(sizeNumbers) });

function SizeRow({ idPrefix, size, onChange }: { idPrefix: string; size: ParcelSize; onChange: (next: ParcelSize) => void }) {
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

interface Props {
  idPrefix: string;
  first: ParcelSize;
  extra: ParcelSize[];
  onChange: (first: ParcelSize, extra: ParcelSize[]) => void;
}

/** Weight and size of each box in one shipment. A new box keeps the size; its weight has to be typed. */
export function ParcelBoxFields({ idPrefix, first, extra, onChange }: Props) {
  const boxes = [first, ...extra];
  return (
    <div className="grid gap-3">
      {boxes.map((box, n) => (
        <fieldset key={n} className={boxes.length > 1 ? "grid gap-2 rounded-md border border-border p-3" : "grid"}>
          {boxes.length > 1 ? (
            <legend className="px-1 text-sm font-medium">
              Box {n + 1} of {boxes.length}
            </legend>
          ) : null}
          <SizeRow
            idPrefix={`${idPrefix}-${n}`}
            size={box}
            onChange={(next) => (n === 0 ? onChange(next, extra) : onChange(first, extra.map((b, i) => (i === n - 1 ? next : b))))}
          />
          {n > 0 ? (
            <Button type="button" variant="ghost" size="sm" className="justify-self-start text-destructive hover:text-destructive" onClick={() => onChange(first, extra.filter((_, i) => i !== n - 1))}>
              <Trash2 className="mr-1.5 size-4" aria-hidden /> Remove box {n + 1}
            </Button>
          ) : null}
        </fieldset>
      ))}
      {boxes.length < MAX_PARCEL_BOXES ? (
        <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => onChange(first, [...extra, { ...(boxes[boxes.length - 1] ?? first), weightGrams: "" }])}>
          <Plus className="mr-1.5 size-4" aria-hidden /> Add another box
        </Button>
      ) : null}
    </div>
  );
}
