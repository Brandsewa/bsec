import { useEffect } from "react";
import { createPortal } from "react-dom";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button, EmptyState, PageContainer, PageSkeleton } from "@bs/ui";
import type { DelhiveryLabel } from "@bs/contracts";
import { orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { code128Widths } from "../../../lib/code128.ts";
import wordmark from "../../../assets/delhivery-wordmark.png";

export const Route = createFileRoute("/_store/apps/delhivery_/label/$bookingId")({
  pendingComponent: () => <PageSkeleton />,
  component: LabelPage,
});

/** A6, the size of Delhivery's own label. On paper only the label exists. */
const PRINT_CSS = `@page { size: 105mm 148.5mm; margin: 0; }
#label-print { display: none; }
@media print {
  body > *:not(#label-print) { display: none !important; }
  #label-print { display: block; }
  html, body { margin: 0; padding: 0; background: #fff; }
}`;

function Barcode({ value, className }: { value: string; className: string }) {
  const widths = code128Widths(value);
  // A quiet zone of ten modules on each side, as scanners expect.
  const total = widths.reduce((n, w) => n + w, 20);
  const bars = widths.flatMap((w, i) => (i % 2 === 0 ? [<rect key={i} x={widths.slice(0, i).reduce((n, v) => n + v, 10)} y={0} width={w} height={50} />] : []));
  return (
    <svg viewBox={`0 0 ${total} 50`} preserveAspectRatio="none" className={`fill-black ${className}`} role="img" aria-label={`Barcode ${value}`}>
      {bars}
    </svg>
  );
}

const rupees = (paise: number) => String(Math.round(paise) / 100);
const bookedOn = (iso: string) => {
  const at = new Date(iso);
  const date = at.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).replace(/ /g, "-");
  return `${date} | ${at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}`;
};

function Label({ d }: { d: DelhiveryLabel }) {
  const cod = d.paymentMode === "COD";
  const amount = cod ? d.codAmount : d.orderTotal;
  return (
    <div className="flex h-[148.5mm] w-[105mm] flex-col overflow-hidden bg-white p-[3mm] font-sans text-[9px] leading-snug text-black">
      <div className="flex h-full flex-col border border-black px-[2mm]">
        <div className="flex h-[13mm] items-center justify-between border-b border-neutral-300">
          {d.seller.logo ? <img src={d.seller.logo} alt={d.seller.name} className="max-h-[10mm] max-w-[35mm] object-contain" /> : <span className="text-[12px] font-bold">{d.seller.name}</span>}
          <img src={wordmark} alt="Delhivery" className="h-[6mm]" />
        </div>
        <div className="border-b border-neutral-300 py-[1mm]">
          {d.environment === "test" ? <p className="border-2 border-black text-center font-bold">TEST LABEL: do not ship</p> : null}
          <p className="text-[11px]">AWB# {d.waybill}</p>
          <Barcode value={d.waybill} className="mx-auto block h-[15mm] w-[68mm]" />
          <div className="flex justify-between">
            <span>{d.to.pincode}</span>
            <strong>AWB# {d.waybill}</strong>
            <span>{d.sortCode ?? ""}</span>
          </div>
        </div>
        <div className="flex border-b border-neutral-300 py-[1mm]">
          <div className="w-[60%] border-r border-neutral-300 pr-[2mm]">
            <p className="text-[12px]">Ship to - <strong>{d.to.name}</strong></p>
            <p>{d.to.address}</p>
            <p className="text-[12px] font-bold">{d.to.city}</p>
            <p className="text-[12px] font-bold">({d.to.state})</p>
            <p className="text-[11px] font-bold">PIN - {d.to.pincode}</p>
            <p>Phone: {d.to.phone}</p>
          </div>
          <div className="flex-1 pl-[2mm]">
            <p className="mt-[2mm] font-bold">{cod ? "COD" : "Pre-paid"} - {d.shippingMode}</p>
            <p className="border-b border-neutral-300 pb-[1mm] text-[12px] font-bold">INR {rupees(amount)}</p>
            <p className="mt-[1mm] font-bold">Date</p>
            <p>{bookedOn(d.bookedAt)}</p>
          </div>
        </div>
        <div className="flex border-b border-neutral-300 py-[1mm]">
          <div className="w-[60%] border-r border-neutral-300 pr-[2mm]">
            <p>Seller:<strong>{d.seller.name}</strong></p>
            <p>{d.seller.address}</p>
            {d.seller.gstin ? <p>GST: {d.seller.gstin}</p> : null}
          </div>
          <div className="min-w-0 flex-1 pl-[2mm]">
            <p className="truncate text-[11px]">{d.reference}</p>
            <Barcode value={d.reference} className="h-[9mm] w-full" />
          </div>
        </div>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="font-bold">
              <th className="py-[1mm]">Product Name</th>
              <th className="w-[9mm] text-right">Qty.</th>
              <th className="w-[12mm] text-right">Price</th>
              <th className="w-[12mm] text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {d.items.map((i, n) => (
              <tr key={n} className="align-top">
                <td>{i.title}{i.variant && i.variant !== "Default" ? ` (${i.variant})` : ""}</td>
                <td className="text-right">{i.quantity}</td>
                <td className="text-right">{rupees(i.unitPrice)}</td>
                <td className="text-right">{rupees(i.unitPrice * i.quantity)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-auto flex justify-between gap-[2mm] py-[1mm]">
          <p>Return Address: {d.seller.address} {d.seller.pincode}</p>
          <p className="shrink-0">Page 1 of 1</p>
        </div>
      </div>
    </div>
  );
}

function LabelPage() {
  const { bookingId } = Route.useParams();
  // Delhivery's own PDF when they give one; ours otherwise.
  const theirs = useQuery(orpc.admin.delhivery.labelPdf.queryOptions({ input: { bookingId } }));
  const query = useQuery(orpc.admin.delhivery.label.queryOptions({ input: { bookingId } }));
  const url = theirs.data?.url;
  useEffect(() => {
    if (url) window.location.replace(url);
  }, [url]);

  if (query.isLoading || theirs.isLoading || url) return <PageSkeleton />;
  const d = query.data;
  if (!d) {
    return (
      <PageContainer>
        <EmptyState title="No label" description={errorMessage(query.error)} />
      </PageContainer>
    );
  }
  return (
    <PageContainer>
      <style>{PRINT_CSS}</style>
      <Button size="sm" className="mb-4 w-fit self-start" onClick={() => window.print()}>
        <Printer className="mr-1.5 size-4" aria-hidden /> Print or save as PDF
      </Button>
      <p className="mb-3 text-xs text-muted-foreground">Label size 105 × 148.5 mm (A6). In the print window, choose your label printer and set scale to 100%.</p>
      <div className="w-fit max-w-full overflow-x-auto border border-border">
        <Label d={d} />
      </div>
      {createPortal(
        <div id="label-print">
          <Label d={d} />
        </div>,
        document.body,
      )}
    </PageContainer>
  );
}
