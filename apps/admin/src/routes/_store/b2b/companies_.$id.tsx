import { must } from "../../../components/b2b/b2b-parts.tsx";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { Badge, Button, ConfirmDialog, EmptyState, Field, FieldLabel, PageContainer, PageHeader, PageSection, PageSkeleton, SectionCard, SimpleSelect, Textarea, toast } from "@bs/ui";
import type { B2bCompanyDetail, B2bPaymentTerm, B2bPriceList } from "@bs/contracts";
import { AddressFields, addressDraft, addressValue, LabeledInput } from "../../../components/b2b/b2b-parts.tsx";
import { money } from "../../../components/order-parts.tsx";
import { useStoreCurrency } from "../../../lib/use-store-currency.ts";
import { useAccess } from "../../../lib/use-can.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { B2bPlanNotice } from "../../../components/b2b/plan-notice.tsx";
import { client, orpc } from "../../../lib/orpc.ts";

export const Route = createFileRoute("/_store/b2b/companies_/$id")({
  pendingComponent: () => <PageSkeleton />,
  component: CompanyPage,
});

const NONE = "none";
const onError = (err: unknown) => toast.error(errorMessage(err));

function CompanyPage() {
  const { id } = Route.useParams();
  const isNew = id === "new";
  const company = useQuery({ ...orpc.admin.b2b.companies.get.queryOptions({ input: { id } }), enabled: !isNew });
  const lists = useQuery(orpc.admin.b2b.priceLists.list.queryOptions({}));
  const settings = useQuery(orpc.admin.b2b.settings.get.queryOptions({}));

  if (lists.isLoading || settings.isLoading || (!isNew && company.isLoading)) return <PageSkeleton />;
  const failed = lists.error ?? settings.error ?? (isNew ? null : company.error);
  if (failed || !lists.data || !settings.data) {
    return (
      <PageContainer>
        <EmptyState icon={AlertTriangle} title="Could not load this company" description={errorMessage(failed)} />
      </PageContainer>
    );
  }
  return <CompanyForm key={company.data?.id ?? "new"} company={company.data ?? null} lists={lists.data} terms={settings.data.paymentTerms} />;
}

/** A salesperson places the order; it then follows the same steps as one the buyer sent. */
function OrderForThem({ companyId }: { companyId: string }) {
  const navigate = useNavigate();
  const [list, setList] = useState("");
  const [note, setNote] = useState("");
  const create = useMutation({
    mutationFn: () => client.admin.b2b.companies.createOrder({ id: companyId, list, ...(note.trim() ? { note } : {}) }),
    onSuccess: ({ id, number }) => {
      toast.success(`${number} created`);
      void navigate({ to: "/b2b/orders/$id", params: { id } });
    },
    onError,
  });
  return (
    <SectionCard title="Place an order for them" description="Uses their prices. You then send the sales order as usual.">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field>
          <FieldLabel htmlFor="b2b-order-list">Items, one per line as SKU, quantity</FieldLabel>
          <Textarea id="b2b-order-list" rows={4} required value={list} onChange={(e) => setList(e.target.value)} />
        </Field>
        <LabeledInput label="Note on the order (optional)" autoComplete="off" value={note} onChange={setNote} />
        <div className="flex justify-end">
          <Button type="submit" variant="outline" disabled={create.isPending}>{create.isPending ? "Creating..." : "Create order"}</Button>
        </div>
      </form>
    </SectionCard>
  );
}

const FROM = { slab: "quantity price", fixed: "fixed price", adjusted: "list percentage", base: "product price" } as const;

/** What this company will see, and why, before they do. */
function PricePreview({ companyId, currency }: { companyId: string; currency: string }) {
  const [q, setQ] = useState("");
  const [quantity, setQuantity] = useState("1");
  const prices = useQuery(orpc.admin.b2b.companies.prices.queryOptions({ input: { id: companyId, q: q.trim() || undefined, quantity: Math.max(1, Math.floor(Number(quantity)) || 1) } }));
  return (
    <SectionCard title="What they see" description="Their price for a quantity, and where it comes from. Save the company first after changing its price list.">
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <LabeledInput label="Search product or SKU" autoComplete="off" value={q} onChange={setQ} />
        <LabeledInput label="Quantity" inputMode="numeric" autoComplete="off" value={quantity} onChange={setQuantity} />
      </div>
      <ul className="mt-3 max-h-72 divide-y divide-border/60 overflow-y-auto">
        {(prices.data ?? []).map((p) => (
          <li key={p.variantId} className="flex flex-wrap justify-between gap-2 py-1.5 text-sm">
            <span>{p.productTitle}{p.variantTitle !== "Default Title" ? ` (${p.variantTitle})` : ""}</span>
            <span className="tabular-nums">
              {p.hidden ? <span className="text-muted-foreground">Hidden from them</span> : <>{money(p.unitPrice, currency)} <span className="text-muted-foreground">{FROM[p.source]}{p.sourceList ? ` · ${p.sourceList}` : ""}{p.minQty > 1 ? ` · min ${p.minQty}` : ""}{p.step > 1 ? ` · steps of ${p.step}` : ""}</span></>}
            </span>
          </li>
        ))}
      </ul>
      {prices.error ? <p className="mt-2 text-sm text-destructive">{errorMessage(prices.error)}</p> : null}
    </SectionCard>
  );
}

const KIND = { order: "Order", payment: "Payment", refund: "Refund", credit: "Claim credit" } as const;

/** The company's running account, with a CSV download for their accountant or yours. */
function Statement({ companyId, name, currency }: { companyId: string; name: string; currency: string }) {
  const statement = useQuery(orpc.admin.b2b.companies.statement.queryOptions({ input: { id: companyId } }));
  const data = statement.data;
  const download = () => {
    if (!data) return;
    const rows = [["Date", "Type", "Order", "Debit", "Credit", "Balance"], ...data.entries.map((e) => [e.date, KIND[e.kind], e.reference, (e.debit / 100).toFixed(2), (e.credit / 100).toFixed(2), (e.balance / 100).toFixed(2)])];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\r\n")], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `statement-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <SectionCard title="Statement" {...(data ? { description: `Owes ${money(data.outstanding, currency)}${data.overdue > 0 ? `, of which ${money(data.overdue, currency)} is overdue (${data.overdueOrders.join(", ")})` : ""}.` } : {})}>
      {data && data.entries.length > 0 ? (
        <>
          <ul className="max-h-72 divide-y divide-border/60 overflow-y-auto">
            {data.entries.map((e, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 py-1.5 text-sm">
                <span>{e.date} · {KIND[e.kind]} · {e.reference}</span>
                <span className="tabular-nums">{e.debit > 0 ? `+${money(e.debit, currency)}` : `-${money(e.credit, currency)}`} <span className="text-muted-foreground">balance {money(e.balance, currency)}</span></span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex justify-end">
            <Button type="button" variant="outline" size="sm" onClick={download}>Download CSV</Button>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{statement.error ? errorMessage(statement.error) : "Nothing yet."}</p>
      )}
    </SectionCard>
  );
}

function CompanyForm({ company, lists, terms }: { company: B2bCompanyDetail | null; lists: B2bPriceList[]; terms: B2bPaymentTerm[] }) {
  const { can } = useAccess();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currency = useStoreCurrency();
  const [name, setName] = useState(company?.name ?? "");
  const [gstin, setGstin] = useState(company?.gstin ?? "");
  const [status, setStatus] = useState(company?.status ?? "active");
  const [priceListId, setPriceListId] = useState(company?.priceListId ?? NONE);
  const [termId, setTermId] = useState(company?.termId ?? NONE);
  const [limit, setLimit] = useState(company?.creditLimit == null ? "" : String(company.creditLimit / 100));
  const [hold, setHold] = useState(company?.holdWhenOverdue ? "yes" : "no");
  const [address, setAddress] = useState(() => addressDraft(company?.shippingAddress));
  const [note, setNote] = useState(company?.note ?? "");
  const [email, setEmail] = useState("");
  const [person, setPerson] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const refresh = (message: string) => {
    toast.success(message);
    void queryClient.invalidateQueries({ queryKey: orpc.admin.b2b.key() });
  };
  const save = useMutation({
    mutationFn: () =>
      client.admin.b2b.companies.save({
        ...(company ? { id: company.id } : {}),
        name,
        gstin: gstin.trim() || null,
        status,
        priceListId: priceListId === NONE ? null : priceListId,
        termId: termId === NONE ? null : termId,
        creditLimit: limit.trim() ? Math.round(Number(limit.replaceAll(",", "")) * 100) : null,
        holdWhenOverdue: hold === "yes",
        shippingAddress: addressValue(address),
        billingAddress: company?.billingAddress ?? null,
        note: note.trim() || null,
      }),
    onSuccess: ({ id }) => {
      refresh("Company saved");
      if (!company) void navigate({ to: "/b2b/companies/$id", params: { id }, replace: true });
    },
    onError,
  });
  const limitBad = limit.trim() !== "" && !/^\d+(\.\d{1,2})?$/.test(limit.replaceAll(",", "").trim());
  const remove = useMutation({
    mutationFn: () => client.admin.b2b.companies.delete({ id: must(company).id }),
    onSuccess: () => {
      refresh("Company deleted");
      void navigate({ to: "/b2b/companies" });
    },
    onError,
  });
  const invite = useMutation({
    mutationFn: () => client.admin.b2b.companies.addContact({ companyId: must(company).id, email, name: person }),
    onSuccess: () => {
      setEmail("");
      setPerson("");
      refresh("Buyer added and invited by email");
    },
    onError,
  });
  const removeContact = useMutation({
    mutationFn: (id: string) => client.admin.b2b.companies.removeContact({ id }),
    onSuccess: () => {
      setRemoving(null);
      refresh("Buyer removed");
    },
    onError,
  });

  return (
    <PageContainer>
      <PageHeader title={company ? company.name : "Add company"} description={company ? `Owes ${money(company.outstanding, currency)} on placed orders.` : "You can invite buyers after saving."} />
      <PageSection>
        <B2bPlanNotice />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (limitBad) return toast.error("Enter the credit limit as a number");
            save.mutate();
          }}
          className="space-y-4"
        >
          <SectionCard title="Company">
            <div className="grid gap-3 sm:grid-cols-2">
              <LabeledInput label="Company name" required value={name} onChange={setName} />
              <LabeledInput label="GSTIN" value={gstin} onChange={(v) => setGstin(v.toUpperCase())} maxLength={15} hint="Printed on their invoices." />
              <Field>
                <FieldLabel htmlFor="b2b-list">Price list</FieldLabel>
                <SimpleSelect id="b2b-list" value={priceListId} onChange={setPriceListId} options={[{ value: NONE, label: "Product prices" }, ...lists.map((l) => ({ value: l.id, label: l.name }))]} />
              </Field>
              <Field>
                <FieldLabel htmlFor="b2b-terms">Usual payment terms</FieldLabel>
                <SimpleSelect id="b2b-terms" value={termId} onChange={setTermId} options={[{ value: NONE, label: "Store default" }, ...terms.map((t) => ({ value: t.id, label: t.name }))]} />
              </Field>
              <LabeledInput label="Credit limit (₹)" inputMode="decimal" value={limit} onChange={setLimit} hint="Most they may owe at once. Empty means no limit." />
              <Field>
                <FieldLabel htmlFor="b2b-hold">When a payment is overdue</FieldLabel>
                <SimpleSelect id="b2b-hold" value={hold} onChange={setHold} options={[{ value: "no", label: "Still allow credit" }, { value: "yes", label: "No new credit: full payment only" }]} />
              </Field>
              <Field>
                <FieldLabel htmlFor="b2b-status">Status</FieldLabel>
                <SimpleSelect id="b2b-status" value={status} onChange={(v) => setStatus(v as "active" | "inactive")} options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive: no trade prices or orders" }]} />
              </Field>
            </div>
          </SectionCard>
          <SectionCard title="Delivery address" description="Used on their purchase orders.">
            <AddressFields value={address} onChange={setAddress} />
            <Field className="mt-3">
              <FieldLabel htmlFor="b2b-note">Internal note</FieldLabel>
              <Textarea id="b2b-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </SectionCard>
          {can("customers.write") ? (
            <div className="flex justify-end gap-2">
              {company ? <Button type="button" variant="ghost" onClick={() => setDeleting(true)}>Delete</Button> : null}
              <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving..." : "Save company"}</Button>
            </div>
          ) : null}
        </form>

        {company && can("orders.write") ? <OrderForThem companyId={company.id} /> : null}

        {company ? <PricePreview companyId={company.id} currency={currency} /> : null}

        {company ? <Statement companyId={company.id} name={company.name} currency={currency} /> : null}

        {company ? (
          <SectionCard title="Buyers" description="They sign in on your store and see this company's prices under Trade orders.">
            <ul className="divide-y divide-border/60">
              {company.contacts.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>{c.name ? `${c.name} · ` : ""}{c.email}</span>
                  <span className="flex items-center gap-2">
                    <Badge variant={c.verified ? "success" : "warning"}>{c.verified ? "Can sign in" : "Has not set a password"}</Badge>
                    {can("customers.write") ? <Button size="sm" variant="ghost" onClick={() => setRemoving(c.id)}>Remove</Button> : null}
                  </span>
                </li>
              ))}
            </ul>
            {can("customers.write") ? (
              <form
                className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
                onSubmit={(e) => {
                  e.preventDefault();
                  invite.mutate();
                }}
              >
                <LabeledInput label="Buyer's name" autoComplete="off" value={person} onChange={setPerson} />
                <LabeledInput label="Buyer's email" type="email" autoComplete="off" required value={email} onChange={setEmail} />
                <Button type="submit" variant="outline" className="self-end" disabled={invite.isPending}>Invite</Button>
              </form>
            ) : null}
          </SectionCard>
        ) : null}

        {company && company.orders.length > 0 ? (
          <SectionCard title="Recent orders">
            <ul className="divide-y divide-border/60">
              {company.orders.map((o) => (
                <li key={o.id} className="flex justify-between py-2 text-sm">
                  <Link to="/b2b/orders/$id" params={{ id: o.id }} className="font-mono underline">{o.number}</Link>
                  <span className="tabular-nums">{money(o.grandTotal, currency)}</span>
                </li>
              ))}
            </ul>
          </SectionCard>
        ) : null}
      </PageSection>

      <ConfirmDialog open={deleting} onOpenChange={setDeleting} title="Delete this company?" description="Its buyers lose their trade prices. Companies with orders cannot be deleted." confirmLabel="Delete" destructive pending={remove.isPending} onConfirm={() => remove.mutate()} />
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)} title="Remove this buyer?" description="Their account stays, without trade prices." confirmLabel="Remove" destructive pending={removeContact.isPending} onConfirm={() => removing && removeContact.mutate(removing)} />
    </PageContainer>
  );
}
