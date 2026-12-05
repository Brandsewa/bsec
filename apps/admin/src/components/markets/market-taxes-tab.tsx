import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Button, ConfirmDialog, Input, SimpleSelect, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, toast } from "@bs/ui";
import type { MarketDetail } from "@bs/contracts";
import { CANADA_RATES, CANADA_SOURCE_URL, SUGGESTED_AS_OF } from "@bs/contracts/tax-suggestions";
import { client, orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";

interface TaxRow {
  id?: string;
  country: string;
  region: string;
  taxName: string;
  ratePercent: string;
  /** "" = every product. */
  taxClassId: string;
  mode: "add" | "replace";
}

export function MarketTaxesTab({
  market,
  onUpdated,
}: {
  market: MarketDetail;
  onUpdated: () => void;
}) {
  const [taxCollect, setTaxCollect] = useState(market.taxCollect);
  const [taxShippingToo, setTaxShippingToo] = useState(market.taxShippingToo);
  const [taxRules, setTaxRules] = useState<TaxRow[]>(
    market.taxRules.map((r) => ({
      id: r.id,
      country: r.country,
      region: r.region,
      taxName: r.taxName,
      ratePercent: String(r.rateBps / 100),
      taxClassId: r.taxClassId ?? "",
      mode: r.mode ?? "add",
    })),
  );
  const [isSaving, setIsSaving] = useState(false);
  const places = useQuery(orpc.admin.taxPlaces.get.queryOptions());
  const classes = useQuery(orpc.admin.taxClasses.list.queryOptions({}));
  const classOptions = [{ value: "", label: "All products" }, ...(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))];
  const [confirmSuggested, setConfirmSuggested] = useState(false);
  const [suggestedAccepted, setSuggestedAccepted] = useState(false);
  const hasCanada = market.countries.includes("CA");

  function loadSuggested() {
    const have = new Set(taxRules.filter((r) => r.country === "CA" && !r.taxClassId).map((r) => `${r.region}|${r.taxName}`));
    const added = CANADA_RATES.filter((r) => !have.has(`${r.region}|${r.taxName}`)).map((r) => ({
      country: "CA",
      region: r.region,
      taxName: r.taxName,
      ratePercent: String(r.rateBps / 100),
      taxClassId: "",
      mode: r.mode,
    }));
    setTaxRules((prev) => [...prev, ...added]);
    setTaxCollect(true);
    setSuggestedAccepted(true);
    setConfirmSuggested(false);
    toast.success(added.length > 0 ? "Suggested rates added. Check them, then save." : "Those rates are already in the list.");
  }

  // Available countries for rules must be within market.countries
  const countryOptions = market.countries.map((c) => ({
    value: c,
    label: c,
  }));

  function handleAddRow() {
    const firstCountry = market.countries[0];
    if (!firstCountry) {
      toast.error("This market has no assigned countries");
      return;
    }
    setTaxRules((prev) => [
      ...prev,
      {
        country: firstCountry,
        region: "*",
        taxName: "Sales Tax",
        ratePercent: "0",
        taxClassId: "",
        mode: "add",
      },
    ]);
  }

  function handleRemoveRow(index: number) {
    setTaxRules((prev) => prev.filter((_, i) => i !== index));
  }

  function handleUpdateRow(index: number, patch: Partial<TaxRow>) {
    setTaxRules((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setIsSaving(true);
    try {
      // 1. Update collection switches
      await client.admin.markets.update({
        id: market.id,
        taxCollect,
        taxShippingToo,
      });

      // 2. Update tax rules
      const formattedRules = taxRules.map((r) => ({
        country: r.country.toUpperCase(),
        region: r.region.trim(),
        taxName: r.taxName.trim(),
        rateBps: Math.round(Number(r.ratePercent || "0") * 100),
        taxClassId: r.taxClassId || null,
        mode: r.region.trim() && r.region.trim() !== "*" ? r.mode : ("add" as const),
      }));

      await client.admin.markets.setTaxRules({
        id: market.id,
        rules: formattedRules,
        ...(suggestedAccepted ? { suggestedAsOf: SUGGESTED_AS_OF } : {}),
      });

      toast.success("Tax rules saved");
      onUpdated();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="min-w-0 space-y-6 text-xs">
      <div>
        <h3 className="font-medium text-foreground text-sm">Tax Collection & Regional Rules</h3>
        <p className="text-muted-foreground mt-0.5">
          Configure whether taxes are collected at checkout for this market. You are responsible for configuring accurate statutory tax rates.
        </p>
      </div>

      <div className="rounded-lg border border-border p-4 bg-muted/10 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-medium text-foreground">Collect taxes in this market</div>
            <div className="text-muted-foreground text-[11px]">Calculate and collect regional sales tax, GST, or VAT at checkout.</div>
          </div>
          <Switch checked={taxCollect} onCheckedChange={setTaxCollect} />
        </div>

        <div className="flex items-center justify-between border-t border-border/60 pt-3">
          <div>
            <div className="font-medium text-foreground">Charge tax on shipping rates</div>
            <div className="text-muted-foreground text-[11px]">Apply the market tax rate to shipping fees in addition to items.</div>
          </div>
          <Switch checked={taxShippingToo} onCheckedChange={setTaxShippingToo} disabled={!taxCollect} />
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-medium text-foreground text-sm">Tax Rates Table</h4>
            <p className="text-muted-foreground mt-0.5">
              A state or province rate can add to the country rate or replace it. A rate for one tax class is used instead of the all-products rate.
              {market.countries.includes("US") ? " County and city taxes are not looked up: enter the combined rate you collect." : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {hasCanada ? (
              <Button type="button" size="sm" variant="outline" onClick={() => setConfirmSuggested(true)}>
                Load suggested rates
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="outline" onClick={handleAddRow} disabled={!taxCollect}>
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Add tax rate
            </Button>
          </div>
        </div>

        {taxRules.length === 0 ? (
          <div className="rounded-md border border-border p-6 text-center text-muted-foreground">
            No tax rates configured for this market.
          </div>
        ) : (
          <div className="rounded-md border border-border overflow-x-auto">
            <Table className="min-w-[920px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-24 min-w-20">Country</TableHead>
                  <TableHead className="w-40">State or province</TableHead>
                  <TableHead className="w-36">Products</TableHead>
                  <TableHead>Tax Name</TableHead>
                  <TableHead className="w-24">Rate (%)</TableHead>
                  <TableHead className="w-40">With country rate</TableHead>
                  <TableHead className="w-16 text-right"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {taxRules.map((rule, idx) => (
                  <TableRow key={idx}>
                    <TableCell>
                      <SimpleSelect
                        ariaLabel="Country"
                        value={rule.country}
                        onChange={(val: string) => handleUpdateRow(idx, { country: val })}
                        options={countryOptions}
                      />
                    </TableCell>
                    <TableCell>
                      {places.data?.regions[rule.country]?.length ? (
                        <SimpleSelect
                          ariaLabel="State or province"
                          value={rule.region || "*"}
                          onChange={(val: string) => handleUpdateRow(idx, { region: val })}
                          options={[{ value: "*", label: "Whole country" }, ...(places.data.regions[rule.country] ?? []).map((r) => ({ value: r.code, label: r.name }))]}
                        />
                      ) : (
                        <Input
                          aria-label="State or province code"
                          value={rule.region}
                          onChange={(e) => handleUpdateRow(idx, { region: e.target.value })}
                          placeholder="*"
                          className="h-8 text-xs font-mono"
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      <SimpleSelect ariaLabel="Products" value={rule.taxClassId} placeholder="All products" onChange={(val: string) => handleUpdateRow(idx, { taxClassId: val })} options={classOptions} />
                    </TableCell>
                    <TableCell>
                      <Input
                        aria-label="Tax name"
                        value={rule.taxName}
                        onChange={(e) => handleUpdateRow(idx, { taxName: e.target.value })}
                        placeholder="e.g. Sales Tax, GST"
                        className="h-8 text-xs"
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        aria-label="Rate in percent"
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={rule.ratePercent}
                        onChange={(e) => handleUpdateRow(idx, { ratePercent: e.target.value })}
                        className="h-8 text-xs font-mono"
                      />
                    </TableCell>
                    <TableCell>
                      {rule.region && rule.region !== "*" ? (
                        <SimpleSelect
                          ariaLabel="With country rate"
                          value={rule.mode}
                          onChange={(val: string) => handleUpdateRow(idx, { mode: val as TaxRow["mode"] })}
                          options={[
                            { value: "add", label: "Adds to it" },
                            { value: "replace", label: "Replaces it" },
                          ]}
                        />
                      ) : (
                        <span className="text-muted-foreground">Country rate</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove ${rule.taxName || "tax rate"}`}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                        onClick={() => handleRemoveRow(idx)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <div className="flex justify-end pt-2">
        <Button type="submit" disabled={isSaving}>
          {isSaving ? "Saving…" : "Save tax settings"}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmSuggested}
        onOpenChange={setConfirmSuggested}
        title="Load suggested Canadian rates?"
        description={`These are suggestions as of ${SUGGESTED_AS_OF}. They may be wrong or out of date, and they do not say whether you must collect a tax. You are responsible for the rates you save. Check each one against the official source.`}
        confirmLabel="I understand, add them"
        cancelLabel="Cancel"
        onConfirm={loadSuggested}
      >
        <a className="text-sm underline" href={CANADA_SOURCE_URL} target="_blank" rel="noreferrer">
          Canada Revenue Agency: rates by province
        </a>
        <p className="text-xs text-muted-foreground">Quebec&apos;s QST (9.975%) is entered as 9.98%, the closest rate that can be stored.</p>
      </ConfirmDialog>
    </form>
  );
}
