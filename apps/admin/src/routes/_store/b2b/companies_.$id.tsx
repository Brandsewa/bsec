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
        <form
          onSubmit={(e) => {
            e.preventDefault();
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
