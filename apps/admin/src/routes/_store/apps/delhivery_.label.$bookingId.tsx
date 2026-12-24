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
  #label-print > * + * { break-before: page; }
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
const money = (paise: number) => (paise / 100).toFixed(2);
const bookedOn = (iso: string) => {
  const at = new Date(iso);
  const date = at.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).replace(/ /g, "-");
  return `${date} | ${at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}`;
};

/** Lines listed on a label; the rest are summed up, as on Delhivery's own. */
const LABEL_LINES = 4;

/** One box's label, laid out like Delhivery's own A6 label. `box` is 0 for the master (or only) box. */
function Label({ d, box }: { d: DelhiveryLabel; box: number }) {
  const cod = d.paymentMode === "COD";
  const child = box > 0;
  const boxCount = 1 + d.childWaybills.length;
  const waybill = child ? (d.childWaybills[box - 1] ?? d.waybill) : d.waybill;
  const number = `${child ? "Child " : boxCount > 1 ? "Master " : ""}AWB# ${waybill}`;
  const shown = d.items.slice(0, LABEL_LINES);
  const hidden = d.items.length - shown.length;
  const units = d.items.reduce((n, i) => n + i.quantity, 0);
  return (
    <div className="h-[148.5mm] w-[105mm] overflow-hidden bg-white p-[3mm] font-sans text-[8.5px] leading-[1.35] text-black">
      <div className="flex h-full flex-col border-[1.5px] border-black">
        <div className="mx-[1mm] flex h-[12mm] shrink-0 items-center justify-between gap-[3mm] border-b border-neutral-300">
          {d.seller.logo ? (
            <img src={d.seller.logo} alt={d.seller.name} className="h-auto max-h-[9mm] w-[16mm] object-contain object-left" />
          ) : (
            <span className="truncate text-[11px] font-bold">{d.seller.name}</span>
          )}
          <img src={wordmark} alt="Delhivery" className="h-auto w-[30mm]" />
        </div>

        <div className="mx-[1mm] shrink-0 border-b border-neutral-300 py-[1mm]">
          {d.environment === "test" ? <p className="border-2 border-black text-center font-bold">TEST LABEL: do not ship</p> : null}
          <div className="flex items-baseline justify-between">
            <span className="text-[11px]">Box Count: {boxCount}</span>
            {child ? <span className="italic">Master AWB-{d.waybill}</span> : null}
          </div>
          <Barcode value={waybill} className="mx-auto block h-[15mm] w-[56mm]" />
          <div className="mt-[0.5mm] flex justify-between">
            <span>{d.to.pincode}</span>
            <strong>{number}</strong>
            <span>{d.sortCode ?? ""}</span>
          </div>
        </div>

        <div className="mx-[1mm] flex shrink-0 border-b border-neutral-300">
          <div className="min-w-0 flex-[3] border-r border-neutral-300 py-[1mm] pr-[2mm]">
            <p className="text-[12px]">
              Ship to - <strong>{d.to.name}</strong>
            </p>
            <p className="line-clamp-3 break-words">{d.to.address}</p>
            <p className="text-[12px] font-bold leading-tight">
              {d.to.city} ({d.to.state})
            </p>
            <p className="text-[11px] font-bold">PIN - {d.to.pincode}</p>
            <p>Phone: {d.to.phone}</p>
          </div>
          <div className="flex-[2] py-[2mm] pl-[2mm]">
            <p className="font-bold">
              {cod ? "COD" : "Pre-paid"} - {d.shippingMode}
            </p>
            {/* Cash is collected once, with the master box, so the other boxes show no amount. */}
            <p className="border-b border-neutral-300 pb-[1.5mm] text-[11px] font-bold">{child ? "See master box" : `INR ${rupees(cod ? d.codAmount : d.orderTotal)}`}</p>
            <p className="mt-[1mm] font-bold">Date</p>
            <p>{bookedOn(d.bookedAt)}</p>
          </div>
        </div>

        <div className="mx-[1mm] flex shrink-0 border-b border-neutral-300 py-[1mm]">
          <div className="min-w-0 flex-[3] border-r border-neutral-300 pr-[2mm]">
            <p>
              Seller:<strong>{d.seller.name}</strong>
            </p>
            <p className="line-clamp-2">{d.seller.address}</p>
            {d.seller.gstin ? <p>GST: {d.seller.gstin}</p> : null}
          </div>
          <div className="min-w-0 flex-[2] pl-[2mm]">
            <p className="truncate text-[11px]">{d.reference}</p>
            <Barcode value={d.reference} className="h-[8mm] w-full" />
          </div>
        </div>

        <div className="mx-[1mm] min-h-0 flex-1 overflow-hidden">
          <table className="w-full table-fixed border-collapse text-left">
            <thead>
              <tr className="font-bold">
                <th className="py-[0.8mm]">Product Name &amp; SKU</th>
                <th className="w-[9mm] text-right">Qty.</th>
                <th className="w-[14mm] text-right">Price</th>
                <th className="w-[14mm] text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i, n) => (
                <tr key={n} className="align-top">
                  <td className="pb-[0.5mm]">
                    <p className="truncate">
                      {i.title}
                      {i.variant && i.variant !== "Default" ? ` (${i.variant})` : ""}
                    </p>
                    {i.sku ? <p className="truncate text-[7.5px] font-bold">SKU:{i.sku}</p> : null}
                  </td>
                  <td className="text-right">{i.quantity}</td>
                  <td className="text-right">{money(i.unitPrice)}</td>
                  <td className="text-right">{money(i.unitPrice * i.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mx-[1mm] flex shrink-0 justify-between bg-neutral-100 [print-color-adjust:exact]">
          <span>{hidden > 0 ? `+ ${hidden} more SKU${hidden === 1 ? "" : "s"}` : ""}</span>
          <span>
            {units} item{units === 1 ? "" : "s"} in total
          </span>
        </div>
        <div className="mx-[1mm] flex shrink-0 items-end justify-between gap-[2mm] py-[1mm]">
          <p className="line-clamp-2">
            Return Address: {d.seller.address} {d.seller.pincode}
          </p>
          <p className="shrink-0">
            Page {box + 1} of {boxCount}
          </p>
        </div>
      </div>
    </div>
  );
}

function LabelPage() {
  const { bookingId } = Route.useParams();
  const query = useQuery(orpc.admin.delhivery.label.queryOptions({ input: { bookingId } }));

  if (query.isLoading) return <PageSkeleton />;
  const d = query.data;
  if (!d) {
    return (
      <PageContainer>
        <EmptyState title="No label" description={errorMessage(query.error)} />
      </PageContainer>
    );
  }
  const boxes = [d.waybill, ...d.childWaybills];
  return (
    <PageContainer>
      <style>{PRINT_CSS}</style>
      <Button size="sm" className="mb-4 w-fit self-start" onClick={() => window.print()}>
        <Printer className="mr-1.5 size-4" aria-hidden /> Print or save as PDF
      </Button>
      <p className="mb-3 text-xs text-muted-foreground">
        {boxes.length > 1 ? `${boxes.length} labels, one for each box. ` : ""}Label size 105 × 148.5 mm (A6). In the print window, choose your label printer and set scale to 100%.
      </p>
      <div className="flex flex-wrap items-start gap-4">
        {boxes.map((waybill, n) => (
          <div key={waybill} className="w-fit max-w-full overflow-x-auto border border-border">
            <Label d={d} box={n} />
          </div>
        ))}
      </div>
      {createPortal(
        <div id="label-print">
          {boxes.map((waybill, n) => (
            <Label key={waybill} d={d} box={n} />
          ))}
        </div>,
        document.body,
      )}
    </PageContainer>
  );
}
