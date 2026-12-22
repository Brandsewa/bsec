import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button, EmptyState, PageContainer, PageSkeleton } from "@bs/ui";
import { formatMoney } from "@bs/contracts/money";
import { orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { code128Widths } from "../../../lib/code128.ts";

export const Route = createFileRoute("/_store/apps/delhivery_/label/$bookingId")({
  pendingComponent: () => <PageSkeleton />,
  component: LabelPage,
});

/** Only the label goes on paper; the admin around it is hidden. */
const PRINT_CSS = `@page { margin: 5mm; }
@media print {
  body * { visibility: hidden; }
  #parcel-label, #parcel-label * { visibility: visible; }
  #parcel-label { position: absolute; left: 0; top: 0; }
}`;

function Barcode({ value }: { value: string }) {
  // A quiet zone of ten modules on each side, as scanners expect.
  const widths = code128Widths(value);
  const total = widths.reduce((n, w) => n + w, 20);
  const bars = widths.flatMap((w, i) =>
    i % 2 === 0 ? [<rect key={i} x={widths.slice(0, i).reduce((n, v) => n + v, 10)} y={0} width={w} height={50} />] : [],
  );
  return (
    <svg viewBox={`0 0 ${total} 50`} preserveAspectRatio="none" className="h-16 w-full fill-black" role="img" aria-label={`Barcode ${value}`}>
      {bars}
    </svg>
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
  return (
    <PageContainer>
      <style>{PRINT_CSS}</style>
      <Button size="sm" className="mb-4 w-fit self-start print:hidden" onClick={() => window.print()}>
        <Printer className="mr-1.5 size-4" aria-hidden /> Print label
      </Button>
      <div id="parcel-label" className="w-[100mm] max-w-full border-2 border-black bg-white p-3 text-[12px] leading-snug text-black">
        <div className="flex items-baseline justify-between">
          <strong className="text-base">Delhivery</strong>
          <span>{d.shippingMode}</span>
        </div>
        {d.environment === "test" ? <p className="my-1 border-2 border-black text-center font-bold">TEST LABEL: do not ship</p> : null}
        <Barcode value={d.waybill} />
        <p className="text-center font-mono text-sm">{d.waybill}</p>
        {d.sortCode ? <p className="text-center text-lg font-bold">{d.sortCode}</p> : null}
        <p className="my-2 border-y-2 border-black py-1 text-center text-base font-bold">
          {d.paymentMode === "COD" ? `CASH ON DELIVERY: ${formatMoney(d.codAmount, "INR")}` : "PREPAID: collect nothing"}
        </p>
        <p className="font-bold">Deliver to</p>
        <p>{d.to.name}, {d.to.phone}</p>
        <p>{d.to.address}</p>
        <p>{d.to.city}, {d.to.state} <strong>{d.to.pincode}</strong></p>
        <hr className="my-2 border-black" />
        <p className="font-bold">From and return to</p>
        <p>{d.from.name}</p>
        <p>{d.from.address} {d.from.pincode}</p>
        <hr className="my-2 border-black" />
        <p>Order {d.orderNumber} · {d.weightGrams} g</p>
        <ul>
          {d.items.map((i, n) => (
            <li key={n}>{i.quantity} × {i.title}{i.variant && i.variant !== "Default" ? ` (${i.variant})` : ""}</li>
          ))}
        </ul>
      </div>
    </PageContainer>
  );
}
