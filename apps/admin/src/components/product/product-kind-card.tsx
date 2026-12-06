import { useId } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bs/ui";

/** Physical or digital: a native radio group, because it is one choice out of two (Modern Web Guidance, forms). */
export function ProductKindCard({ kind, onChange, disabled }: { kind: "physical" | "digital"; onChange: (k: "physical" | "digital") => void; disabled?: boolean }) {
  const name = useId();
  const options = [
    { value: "physical", title: "Physical product", hint: "Shipped to the buyer. Stock, shipping and returns apply." },
    { value: "digital", title: "Digital product", hint: "Files, links, messages or licence keys delivered from the buyer's account after payment. Paid online only, no shipping, no returns." },
  ] as const;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base font-semibold">Product type</CardTitle>
        <CardDescription>Decides how this product is delivered.</CardDescription>
      </CardHeader>
      <CardContent>
        <fieldset className="grid gap-2" disabled={disabled}>
          <legend className="sr-only">Product type</legend>
          {options.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 has-[:checked]:border-primary/60 has-[:checked]:bg-primary/5">
              <input type="radio" name={name} value={o.value} checked={kind === o.value} onChange={() => onChange(o.value)} className="mt-1" />
              <span>
                <span className="block text-sm font-medium text-foreground">{o.title}</span>
                <span className="block text-xs text-muted-foreground">{o.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </CardContent>
    </Card>
  );
}
