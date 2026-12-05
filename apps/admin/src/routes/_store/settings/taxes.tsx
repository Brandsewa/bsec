import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { AlertTriangle } from "lucide-react";
import { GSTIN_PATTERN, type TaxClassItem } from "@bs/contracts";
import { EmptyState, FormSkeleton, PageSkeleton, toast } from "@bs/ui";
import { Alert } from "@bs/ui";
import { Button } from "@bs/ui";
import { Checkbox } from "@bs/ui";
import { FieldError } from "@bs/ui";
import { Input } from "@bs/ui";
import { Field } from "@bs/ui";
import { HeaderActions, SettingsCard, SettingsPageFrame, useUnsavedGuard } from "../../../components/settings/settings-page.tsx";
import { SimpleSelect } from "@bs/ui";
import { orpc, type client } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { INDIAN_STATES } from "../../../lib/india.ts";
import { TaxClassesCard } from "../../../components/settings/tax-classes.tsx";
import { TaxRegions } from "../../../components/settings/tax-regions.tsx";
import { TaxTestCard } from "../../../components/settings/tax-test.tsx";
import { MediaField } from "@bs/content-admin/media/media-field.tsx";

export const Route = createFileRoute("/_store/settings/taxes")({
  pendingComponent: () => <PageSkeleton />,
  component: TaxSettingsPage,
});

const TITLE = "Taxes";
const DESCRIPTION = "What tax your store charges and prints on invoices.";
const INDIA_DESCRIPTION = "GST details used on your tax invoices. Your state decides whether a sale is charged CGST + SGST or IGST.";

export function TaxSettingsPage() {
  const query = useQuery(orpc.admin.taxSettings.get.queryOptions());
  const places = useQuery(orpc.admin.taxPlaces.get.queryOptions());

  if (query.isLoading || places.isLoading) {
    return (
      <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
        <SettingsCard>
          <FormSkeleton />
        </SettingsCard>
      </SettingsPageFrame>
    );
  }
  if (query.isError || !query.data || !places.data) {
    return (
      <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
        <SettingsCard>
          <EmptyState
            icon={AlertTriangle}
            title="Could not load tax settings"
            description={errorMessage(query.error ?? places.error)}
            action={<Button onClick={() => void Promise.all([query.refetch(), places.refetch()])}>Try again</Button>}
          />
        </SettingsCard>
      </SettingsPageFrame>
    );
  }

  return <TaxForm initial={query.data} places={places.data} />;
}

interface TaxData {
  taxCollection: boolean;
  gstin: string | null;
  sellerState: string | null;
  pricesIncludeTax: boolean;
  shippingTax: "highest_line_rate" | "none";
  defaultTaxClassId?: string | null | undefined;
  signatureMediaId: string | null;
  classes: TaxClassItem[];
  version: number;
}

function TaxForm({ initial, places }: { initial: TaxData; places: Awaited<ReturnType<typeof client.admin.taxPlaces.get>> }) {
  const india = places.merchantCountry === "IN";
  const queryClient = useQueryClient();
  const update = useMutation(orpc.admin.taxSettings.update.mutationOptions());

  const [taxCollection, setTaxCollection] = useState(initial.taxCollection);
  const [gstin, setGstin] = useState(initial.gstin ?? "");
  const [sellerState, setSellerState] = useState(initial.sellerState ?? "");
  const [pricesIncludeTax, setPricesIncludeTax] = useState(initial.pricesIncludeTax);
  const [shippingTax, setShippingTax] = useState<"highest_line_rate" | "none">(initial.shippingTax);
  const [signatureMediaId, setSignatureMediaId] = useState(initial.signatureMediaId);
  const [error, setError] = useState<string | null>(null);

  const dirty =
    taxCollection !== initial.taxCollection ||
    gstin !== (initial.gstin ?? "") ||
    sellerState !== (initial.sellerState ?? "") ||
    pricesIncludeTax !== initial.pricesIncludeTax ||
    shippingTax !== initial.shippingTax ||
    signatureMediaId !== initial.signatureMediaId;

  const guard = useUnsavedGuard(dirty);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const g = gstin.trim().toUpperCase();
    if (g && !GSTIN_PATTERN.test(g)) {
      setError("Enter a valid 15-character GSTIN, for example 29AAFCD5862R1ZR.");
      return;
    }
    setError(null);

    update.mutate(
      {
        taxCollection,
        gstin: g || null,
        sellerState: sellerState || null,
        pricesIncludeTax,
        shippingTax,
        signatureMediaId,
        expectedVersion: initial.version,
      },
      {
        onSuccess: () => {
          toast.success("Tax settings saved");
          void queryClient.invalidateQueries({ queryKey: orpc.admin.taxSettings.key() });
          void queryClient.invalidateQueries({ queryKey: orpc.admin.settings.key() });
        },
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  }

  return (
    <SettingsPageFrame title={TITLE} description={india ? INDIA_DESCRIPTION : DESCRIPTION}>
      {guard}
      <HeaderActions>
        <Button type="submit" form="settings-taxes" disabled={update.isPending || !dirty}>
          {update.isPending ? "Saving…" : "Save changes"}
        </Button>
      </HeaderActions>

      <form id="settings-taxes" onSubmit={onSubmit} className="min-w-0 space-y-6">
        {india && !initial.sellerState && taxCollection ? (
          <Alert role="alert">
            Your state is not set. Choose your state below so CGST/SGST and IGST are calculated accurately.
          </Alert>
        ) : null}

        {india ? (
          <>
        <SettingsCard
          title="Tax collection"
          description="Enable or disable GST tax lines on invoices and checkout"
        >
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-foreground cursor-pointer">
              <Checkbox checked={taxCollection} onCheckedChange={(c) => setTaxCollection(c === true)} />
              Collect GST on customer orders
            </label>
            <p className="text-xs text-muted-foreground pl-6">
              When disabled, orders are non-taxable (suitable for businesses below the turnover threshold).
            </p>
          </div>
        </SettingsCard>

        {taxCollection ? (
          <>
            <SettingsCard
              title="GST registration"
              description="Your business GSTIN and registered state of supply"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="gstin" label="GSTIN" hint="Leave blank if not registered.">
                  <Input
                    id="gstin"
                    maxLength={15}
                    autoCapitalize="characters"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    aria-invalid={Boolean(error)}
                  />
                  {error ? <FieldError>{error}</FieldError> : null}
                </Field>
                <Field id="sellerState" label="Place of supply state" hint="State your GST is registered in.">
                  <SimpleSelect
                    id="sellerState"
                    value={sellerState}
                    placeholder="Select state"
                    onChange={setSellerState}
                    options={INDIAN_STATES.map((s) => ({ value: s, label: s }))}
                  />
                </Field>
              </div>
            </SettingsCard>

            <SettingsCard
              title="Pricing & shipping tax rules"
              description="Tax treatment of catalogue product prices and shipping charges"
            >
              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="flex items-center gap-2 text-sm font-medium text-foreground cursor-pointer">
                    <Checkbox checked={pricesIncludeTax} onCheckedChange={(c) => setPricesIncludeTax(c === true)} />
                    Product prices already include GST
                  </label>
                  <p className="text-xs text-muted-foreground pl-6">
                    When on, the invoice splits the price you charge into taxable value and GST. When off, GST is added on top.
                  </p>
                </div>

                <div className="max-w-md pt-2">
                  <Field id="shippingTax" label="Shipping tax rule" hint="How tax is charged on shipping fees.">
                    <SimpleSelect
                      id="shippingTax"
                      value={shippingTax}
                      onChange={(v) => setShippingTax(v as "highest_line_rate" | "none")}
                      options={[
                        { value: "highest_line_rate", label: "Tax at highest product rate in cart (mixed supply)" },
                        { value: "none", label: "No tax on shipping" },
                      ]}
                    />
                  </Field>
                </div>
              </div>
            </SettingsCard>
          </>
        ) : null}
          </>
        ) : null}

        <SettingsCard title="Invoice signature" description="Printed above “Authorised signatory” on your invoices">
          <MediaField
            label="Signature image"
            value={signatureMediaId}
            onChange={setSignatureMediaId}
            accept={["image"]}
            description="A dark signature on a white or transparent background, about 3 times wider than tall. Like other media library files, anyone with the file’s link can open it."
          />
        </SettingsCard>
      </form>

      {!india || taxCollection ? <TaxClassesCard classes={initial.classes} india={india} /> : null}
      <TaxRegions places={places} />
      <TaxTestCard classes={initial.classes} regions={places.regions} merchantCountry={places.merchantCountry} />
    </SettingsPageFrame>
  );
}
