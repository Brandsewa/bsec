import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Button, Field, FormSkeleton, Input, SimpleSelect, toast } from "@bs/ui";
import { SettingsCard } from "./settings-page.tsx";
import { MarketTaxesTab } from "../markets/market-taxes-tab.tsx";
import { client, orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";

type Places = Awaited<ReturnType<typeof client.admin.taxPlaces.get>>;

const countryName = (code: string) => new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;

/** Rates and registration numbers for the markets that use rate rows (everything except India GST). */
export function TaxRegions({ places }: { places: Places }) {
  const queryClient = useQueryClient();
  const list = useQuery(orpc.admin.markets.list.queryOptions());
  const markets = (list.data?.markets ?? []).filter((m) => !(m.isBase && places.merchantCountry === "IN"));
  const [chosen, setChosen] = useState("");
  const marketId = markets.find((m) => m.id === chosen)?.id ?? markets[0]?.id ?? "";
  const detail = useQuery({ ...orpc.admin.markets.get.queryOptions({ input: { id: marketId } }), enabled: Boolean(marketId) });
  const countries = [...new Set(markets.flatMap((m) => m.countries))].sort();

  if (!marketId) return null;
  return (
    <>
      <SettingsCard className="min-w-0" title="Tax regions" description="The rates charged where you sell, one market at a time. Add countries under Settings, Markets.">
        <div className="space-y-4">
          {markets.length > 1 ? (
            <div className="max-w-sm">
              <Field id="taxMarket" label="Market">
                <SimpleSelect id="taxMarket" value={marketId} onChange={setChosen} options={markets.map((m) => ({ value: m.id, label: m.name }))} />
              </Field>
            </div>
          ) : null}
          {detail.data ? (
            <MarketTaxesTab
              key={`${detail.data.id}:${detail.dataUpdatedAt}`}
              market={detail.data}
              onUpdated={() => void queryClient.invalidateQueries({ queryKey: orpc.admin.markets.key() })}
            />
          ) : detail.isError ? (
            <p role="alert" className="text-sm text-destructive">{errorMessage(detail.error)}</p>
          ) : (
            <FormSkeleton />
          )}
        </div>
      </SettingsCard>
      {countries.length > 0 ? <Registrations places={places} countries={countries} /> : null}
    </>
  );
}

function Registrations({ places, countries }: { places: Places; countries: string[] }) {
  const queryClient = useQueryClient();
  const saved = (c: string) => places.registrations.filter((r) => r.country === c).map((r) => ({ region: r.region, number: r.number }));
  const [country, setCountry] = useState(countries[0] ?? "");
  const [rows, setRows] = useState(() => saved(countries[0] ?? ""));
  const [saving, setSaving] = useState(false);
  const regions = places.regions[country] ?? [];

  async function save() {
    setSaving(true);
    try {
      await client.admin.taxPlaces.setRegistrations({ country, rows: rows.filter((r) => r.number.trim()) });
      await queryClient.invalidateQueries({ queryKey: orpc.admin.taxPlaces.key() });
      toast.success("Registration numbers saved");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }
  const patch = (index: number, next: Partial<{ region: string; number: string }>) => setRows(rows.map((r, i) => (i === index ? { ...r, ...next } : r)));

  return (
    <SettingsCard title="Tax registration numbers" description="Printed on invoices for orders delivered to that country, state or province.">
      <div className="space-y-3">
        <div className="max-w-sm">
          <Field id="regCountry" label="Country">
            <SimpleSelect
              id="regCountry"
              value={country}
              onChange={(c) => {
                setCountry(c);
                setRows(saved(c));
              }}
              options={countries.map((c) => ({ value: c, label: countryName(c) }))}
            />
          </Field>
        </div>
        {rows.map((row, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            {regions.length > 0 ? (
              <div className="w-52">
                <SimpleSelect
                  ariaLabel="State or province"
                  value={row.region}
                  onChange={(region) => patch(i, { region })}
                  options={[{ value: "*", label: "Whole country" }, ...regions.map((r) => ({ value: r.code, label: r.name }))]}
                />
              </div>
            ) : null}
            <Input aria-label="Registration number" className="max-w-xs" maxLength={40} value={row.number} onChange={(e) => patch(i, { number: e.target.value })} />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove registration number" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setRows([...rows, { region: "*", number: "" }])}>
            <Plus className="mr-1.5 h-4 w-4" /> Add number
          </Button>
          <Button type="button" size="sm" disabled={saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save numbers"}
          </Button>
        </div>
      </div>
    </SettingsCard>
  );
}
