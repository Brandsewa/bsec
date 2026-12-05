import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import type { TaxClassItem } from "@bs/contracts";
import { Button, Field, Input, SimpleSelect } from "@bs/ui";
import { SettingsCard } from "./settings-page.tsx";
import { orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";

type Regions = Record<string, Array<{ code: string; name: string }>>;

/** "What would an order delivered here be taxed?" Uses the saved settings, the same ones checkout reads. */
export function TaxTestCard({ classes, regions, merchantCountry }: { classes: TaxClassItem[]; regions: Regions; merchantCountry: string }) {
  const test = useMutation(orpc.admin.taxPlaces.test.mutationOptions());
  const [country, setCountry] = useState(merchantCountry);
  const [region, setRegion] = useState("");
  const [classId, setClassId] = useState("");
  const [amount, setAmount] = useState("100");
  const taxClassId = classId || (classes.find((c) => c.isDefault)?.id ?? classes[0]?.id ?? "");
  const money = (minor: number, currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).format(minor / 100);

  function run(e: FormEvent) {
    e.preventDefault();
    test.mutate({ country, region, taxClassId, amount: Math.round(Number(amount) * 100) });
  }
  const result = test.data;

  return (
    <SettingsCard title="Test an address" description="See the tax on one product delivered somewhere. Save your changes first.">
      <form onSubmit={run} className="grid gap-4 sm:grid-cols-2">
        <Field id="testCountry" label="Country code" hint="Two letters, for example US or CA.">
          <Input
            id="testCountry"
            required
            maxLength={2}
            pattern="[A-Za-z]{2}"
            autoCapitalize="characters"
            value={country}
            onChange={(e) => {
              setCountry(e.target.value.toUpperCase());
              setRegion("");
            }}
          />
        </Field>
        {regions[country]?.length ? (
          <Field id="testRegion" label="State or province">
            <SimpleSelect id="testRegion" value={region} placeholder="Select" onChange={setRegion} options={regions[country].map((r) => ({ value: r.code, label: r.name }))} />
          </Field>
        ) : null}
        <Field id="testClass" label="Tax class">
          <SimpleSelect id="testClass" value={taxClassId} onChange={setClassId} options={classes.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field id="testAmount" label="Product price">
          <Input id="testAmount" type="number" inputMode="decimal" min={0} max={10000000} step={0.01} required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" variant="outline" disabled={test.isPending || !taxClassId}>
            {test.isPending ? "Checking…" : "Check tax"}
          </Button>
        </div>
      </form>
      <div role="status" className="mt-3 text-sm">
        {test.isError ? <p className="text-destructive">{errorMessage(test.error)}</p> : null}
        {result && !result.marketName ? <p>No market sells to this country. Add it under Settings, Markets.</p> : null}
        {result?.marketName ? (
          <>
            <p className="font-medium">
              {result.marketName}: {result.tax > 0 ? `${money(result.tax, result.currency)} tax, ${result.included ? "included in the price" : "added to the price"}` : "no tax"}
            </p>
            {!result.live ? <p className="text-muted-foreground">This market is not live yet, so shoppers cannot order from there.</p> : null}
            <ul className="text-muted-foreground">
              {result.lines.map((line) => (
                <li key={`${line.name}-${line.rateBps}`}>
                  {line.name} {line.rateBps / 100}%: {money(line.amount, result.currency)}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </SettingsCard>
  );
}
