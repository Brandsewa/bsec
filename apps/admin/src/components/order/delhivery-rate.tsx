import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button, Field, FieldLabel, SimpleSelect } from "@bs/ui";
import type { DelhiveryDraftOptions } from "@bs/contracts";
import { client, orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { ParcelBoxFields, parcelInput, sizeStrings, type ParcelSize } from "./parcel-size-fields.tsx";

export interface DraftCourierQuote {
  id: string;
  amountPaise: number;
  /** What the quote was made for; it is dropped when the items, pincode or payment change. */
  forKey: string;
}

interface Props {
  items: Array<{ variantId: string; quantity: number }>;
  pincode: string;
  paymentMode: "COD" | "Prepaid";
  quoteKey: string;
  quote: DraftCourierQuote | null;
  onQuote: (quote: DraftCourierQuote | null) => void;
  money: (paise: number) => string;
}

/** "Ship by Delhivery" on a manual order: size the parcel and fetch the rate. Nothing is booked here. */
export function DelhiveryRate(props: Props) {
  const options = useQuery({
    ...orpc.admin.delhivery.draftOptions.queryOptions({ input: { items: props.items } }),
    // Keeps the form, and any boxes already typed, on screen while the weight is worked out again.
    placeholderData: keepPreviousData,
  });
  if (options.isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (!options.data) return <p className="text-destructive">{errorMessage(options.error)}</p>;
  if (options.data.pickupPoints.length === 0) return <p className="text-muted-foreground">Add a pickup address under Apps, Delhivery first.</p>;
  return <RateForm {...props} options={options.data} />;
}

function RateForm({ options, pincode, paymentMode, quoteKey, quote, onQuote, money }: Props & { options: DelhiveryDraftOptions }) {
  const [pickupPointId, setPickupPointId] = useState(options.pickupPoints[0]?.id ?? "");
  const [mode, setMode] = useState(options.defaults.shippingMode);
  // Until the merchant types, the weight follows the products on the order.
  const [typed, setTyped] = useState<Partial<ParcelSize>>({});
  const [extra, setExtra] = useState<ParcelSize[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const size: ParcelSize = { ...sizeStrings(options.defaults), ...typed };
  const current = quote?.forKey === quoteKey ? quote : null;
  const pinReady = /^\d{6}$/.test(pincode);

  const changed = () => {
    setProblem("");
    onQuote(null);
  };

  async function calculate() {
    if (extra.some((box) => Object.values(box).some((v) => !(Number(v) >= 1)))) return setProblem("Enter the weight and size of every box.");
    setBusy(true);
    setProblem("");
    try {
      const res = await client.admin.delhivery.quoteDraft({ pickupPointId, destinationPincode: pincode, mode, paymentMode, ...parcelInput(size, extra) });
      onQuote({ id: res.quoteId, amountPaise: res.amountPaise, forKey: quoteKey });
    } catch (err) {
      onQuote(null);
      setProblem(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="rate-pickup">Collect from</FieldLabel>
          <SimpleSelect id="rate-pickup" value={pickupPointId} onChange={(v) => { setPickupPointId(v); changed(); }} options={options.pickupPoints.map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
        <Field>
          <FieldLabel htmlFor="rate-mode">Delivery speed</FieldLabel>
          <SimpleSelect id="rate-mode" value={mode} onChange={(v) => { setMode(v === "Express" ? "Express" : "Surface"); changed(); }} options={[{ value: "Surface", label: "Surface" }, { value: "Express", label: "Express (by air)" }]} />
        </Field>
      </div>
      <ParcelBoxFields idPrefix="rate" first={size} extra={extra} onChange={(first, rest) => { setTyped(first); setExtra(rest); changed(); }} />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" disabled={busy || !pinReady} onClick={() => void calculate()}>
          {busy ? "Calculating…" : "Calculate"}
        </Button>
        <output className={`flex h-9 items-center justify-center rounded-md border text-base font-semibold ${current ? "border-primary bg-primary/10 text-foreground" : "border-dashed border-border text-muted-foreground"}`}>
          {current ? money(current.amountPaise) : "Not calculated"}
        </output>
      </div>
      {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
      <p className="text-xs text-muted-foreground">
        {pinReady ? "Delhivery's rate, GST included, becomes the shipping charge. Nothing is booked yet." : "Enter the shipping pincode first."}
        {options.environment === "test" ? " Test mode." : ""}
      </p>
    </div>
  );
}
