import { must } from "../../../components/b2b/b2b-parts.tsx";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Pencil, Plus } from "lucide-react";
import { Badge, Button, ConfirmDialog, EmptyState, Field, FieldLabel, PageContainer, PageHeader, PageSection, PageSkeleton, SectionCard, SimpleSelect, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsList, TabsTrigger, Textarea, toast } from "@bs/ui";
import type { B2bCompanyDetail, B2bPaymentTerm, B2bPriceList } from "@bs/contracts";
import { useStoreCountry } from "../../../lib/store-country.ts";
import { AddressFields, addressDraft, addressValue, LabeledInput, StageBadge } from "../../../components/b2b/b2b-parts.tsx";
import { CreateOrderDialog } from "../../../components/b2b/create-order-dialog.tsx";
import { StatementTab } from "../../../components/b2b/statement-tab.tsx";
import { money } from "../../../components/order-parts.tsx";
import { useStoreCurrency } from "../../../lib/use-store-currency.ts";
import { useAccess } from "../../../lib/use-can.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { B2bPlanNotice, useB2bPlanIncluded } from "../../../components/b2b/plan-notice.tsx";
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
  const form = (onDone: () => void) => <CompanyForm key={company.data?.id ?? "new"} company={company.data ?? null} lists={lists.data} terms={settings.data.paymentTerms} onDone={onDone} />;
  if (!company.data) return form(() => undefined);
  return <CompanyScreen key={company.data.id} company={company.data} terms={settings.data.paymentTerms} form={form} />;
}

function CompanyForm({ company, lists, terms, onDone }: { company: B2bCompanyDetail | null; lists: B2bPriceList[]; terms: B2bPaymentTerm[]; onDone: () => void }) {
  const { can } = useAccess();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState(company?.name ?? "");
  const [gstin, setGstin] = useState(company?.gstin ?? "");
  const [status, setStatus] = useState(company?.status ?? "active");
  const [priceListId, setPriceListId] = useState(company?.priceListId ?? NONE);
  const [termId, setTermId] = useState(company?.termId ?? NONE);
  const [limit, setLimit] = useState(company?.creditLimit == null ? "" : String(company.creditLimit / 100));
  const [hold, setHold] = useState(company?.holdWhenOverdue ? "yes" : "no");
  const storeCountry = useStoreCountry();
  const [address, setAddress] = useState(() => addressDraft(company?.shippingAddress, storeCountry));
  const [note, setNote] = useState(company?.note ?? "");
  const [deleting, setDeleting] = useState(false);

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
      else onDone();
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
  return (
    <PageContainer>
      <PageHeader title={company ? `Edit ${company.name}` : "Add company"} description={company ? company.code : "You can invite buyers after saving."} />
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
              {company ? <Button type="button" variant="ghost" className="mr-auto text-destructive" onClick={() => setDeleting(true)}>Delete</Button> : null}
              <Button type="button" variant="outline" onClick={() => (company ? onDone() : void navigate({ to: "/b2b/companies" }))}>Cancel</Button>
              <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving..." : "Save company"}</Button>
            </div>
          ) : null}
        </form>

      </PageSection>

      <ConfirmDialog open={deleting} onOpenChange={setDeleting} title="Delete this company?" description="Its buyers lose their trade prices. Companies with orders cannot be deleted." confirmLabel="Delete" destructive pending={remove.isPending} onConfirm={() => remove.mutate()} />
    </PageContainer>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

/** A saved company, read first: orders on the left, its details on the right, the statement on its own tab. */
function CompanyScreen({ company, terms, form }: { company: B2bCompanyDetail; terms: B2bPaymentTerm[]; form: (onDone: () => void) => ReactNode }) {
  const { can } = useAccess();
  const included = useB2bPlanIncluded();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currency = useStoreCurrency();
  const [editing, setEditing] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [email, setEmail] = useState("");
  const [person, setPerson] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [lookup, setLookup] = useState("");
  const found = useQuery({
    ...orpc.admin.customers.list.queryOptions({ input: { search: lookup.trim(), limit: 6, view: "all" } }),
    enabled: lookup.trim().length >= 2,
  });
  const inCompany = new Set(company.contacts.map((c) => c.email.toLowerCase()));

  const refresh = (message: string) => {
    toast.success(message);
    void queryClient.invalidateQueries({ queryKey: orpc.admin.b2b.key() });
  };
  const onError = (err: unknown) => toast.error(errorMessage(err));
  const invite = useMutation({
    mutationFn: () => client.admin.b2b.companies.addContact({ companyId: company.id, email, name: person }),
    onSuccess: () => {
      setEmail("");
      setPerson("");
      refresh("Buyer added. They have been emailed.");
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

  if (editing) return form(() => setEditing(false));

  // The same rule the server enforces: an order needs a buyer who can sign in, on an active company.
  const blocked = company.status !== "active" ? "This company is inactive." : !company.contacts.some((c) => c.verified) ? "No buyer of this company has set a password yet." : null;
  const address = company.shippingAddress;
  return (
    <PageContainer>
      <PageHeader
        title={company.name}
        description={`${company.code} · Owes ${money(company.outstanding, currency)} on placed orders.`}
        aside={
          <div className="flex flex-wrap items-center gap-2">
            {can("customers.write") ? (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <Pencil aria-hidden /> Edit
              </Button>
            ) : null}
            {included && can("orders.write") ? (
              <Button size="sm" disabled={blocked !== null} onClick={() => setOrdering(true)}>
                <Plus aria-hidden /> Create order
              </Button>
            ) : null}
          </div>
        }
      />
      <PageSection>
        <B2bPlanNotice />
        {!company.access.enabled && included ? (
          <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground">
            B2B ordering is switched off for your store, so buyers cannot see trade prices or the B2B orders page yet.{" "}
            <Link to="/settings/b2b" className="font-medium underline underline-offset-2">Turn it on in Settings</Link>.
          </p>
        ) : null}
        {blocked && can("orders.write") ? <p className="text-sm text-muted-foreground">You cannot create an order yet. {blocked}</p> : null}
        <Tabs defaultValue="details">
          <TabsList>
            <TabsTrigger value="details">Details</TabsTrigger>
            <TabsTrigger value="statement">Statement</TabsTrigger>
          </TabsList>
          <TabsContent value="details" className="pt-3">
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_23rem]">
              <SectionCard title="Recent orders">
                {company.orders.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No orders yet.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Order</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead className="text-right">Owed</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {company.orders.map((o) => (
                        <TableRow key={o.id}>
                          <TableCell className="whitespace-nowrap text-muted-foreground">{new Date(o.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            <Link to="/b2b/orders/$id" params={{ id: o.id }} className="font-mono underline">{o.number}</Link>
                          </TableCell>
                          <TableCell><StageBadge stage={o.stage} /></TableCell>
                          <TableCell className="text-right tabular-nums">{money(o.grandTotal, currency)}</TableCell>
                          <TableCell className="text-right tabular-nums">{o.owed === null ? "" : money(o.owed, currency)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </SectionCard>

              <div className="grid min-w-0 gap-4">
                <SectionCard title="Company">
                  <dl className="text-sm">
                    <Detail label="Company ID"><span className="font-mono">{company.code}</span></Detail>
                    <Detail label="GSTIN">{company.gstin ?? "—"}</Detail>
                    <Detail label="Price list">{company.priceListName ?? "Product prices"}</Detail>
                    <Detail label="Payment terms">{terms.find((t) => t.id === company.termId)?.name ?? "Store default"}</Detail>
                    <Detail label="Credit limit">{company.creditLimit === null ? "No limit" : money(company.creditLimit, currency)}</Detail>
                    <Detail label="When overdue">{company.holdWhenOverdue ? "No new credit: full payment only" : "Still allow credit"}</Detail>
                    <Detail label="Status"><Badge variant={company.status === "active" ? "success" : "outline"}>{company.status === "active" ? "Active" : "Inactive"}</Badge></Detail>
                    {company.note ? <Detail label="Internal note">{company.note}</Detail> : null}
                  </dl>
                </SectionCard>

                <SectionCard title="Delivery address">
                  {address ? (
                    <address className="text-sm not-italic">
                      <span className="block font-medium">{address.fullName}</span>
                      <span className="block">{[address.addressLine1, address.addressLine2].filter(Boolean).join(", ")}</span>
                      <span className="block">{[address.city, address.state, address.pincode].filter(Boolean).join(", ")}</span>
                      <span className="block">{address.phone}</span>
                    </address>
                  ) : (
                    <p className="text-sm text-muted-foreground">No address saved.</p>
                  )}
                </SectionCard>

                <SectionCard title="Buyers" description="They sign in on your store and see this company's prices under B2B orders.">
                  <ul className="divide-y divide-border/60">
                    {company.contacts.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span className="min-w-0 break-words">{c.name ? `${c.name} · ` : ""}{c.email}</span>
                        <span className="flex items-center gap-2">
                          <Badge variant={c.verified ? "success" : "warning"}>{c.verified ? "Can sign in" : "Has not set a password"}</Badge>
                          {can("customers.write") ? <Button size="sm" variant="ghost" onClick={() => setRemoving(c.id)}>Remove</Button> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {can("customers.write") ? (
                    <form
                      className="mt-3 grid gap-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        invite.mutate();
                      }}
                    >
                      <div className="grid gap-1.5">
                        <LabeledInput label="Find an existing customer" type="search" autoComplete="off" value={lookup} onChange={setLookup} />
                        <p className="text-xs text-muted-foreground">Already shop with you? Search by name, email or phone, then pick them. They keep their password and orders.</p>
                        {lookup.trim().length >= 2 ? (
                          <ul className="divide-y divide-border/60 rounded-md border border-border">
                            {(found.data?.items ?? []).map((c) => (
                              <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                                <span className="min-w-0 break-words">{c.name ? `${c.name} · ` : ""}{c.email}</span>
                                {c.b2bCompany || inCompany.has(c.email.toLowerCase()) ? (
                                  <Badge variant="outline">Already B2B{c.b2bCompany ? ` · ${c.b2bCompany.name}` : ""}</Badge>
                                ) : (
                                  <Button type="button" size="sm" variant="ghost" onClick={() => { setEmail(c.email); setPerson(c.name); setLookup(""); }}>Select</Button>
                                )}
                              </li>
                            ))}
                            {found.isSuccess && found.data.items.length === 0 ? <li className="px-3 py-1.5 text-sm text-muted-foreground">No customer found. Type their email below to invite someone new.</li> : null}
                          </ul>
                        ) : null}
                      </div>
                      <LabeledInput label="Buyer's name" autoComplete="off" value={person} onChange={setPerson} />
                      <LabeledInput label="Buyer's email" type="email" autoComplete="off" required value={email} onChange={setEmail} />
                      <Button type="submit" variant="outline" size="sm" className="justify-self-end" disabled={invite.isPending}>Add buyer</Button>
                    </form>
                  ) : null}
                </SectionCard>
              </div>
            </div>
          </TabsContent>
          <TabsContent value="statement" className="pt-3">
            <StatementTab companyId={company.id} name={company.name} currency={currency} />
          </TabsContent>
        </Tabs>
      </PageSection>
      {ordering ? (
        <CreateOrderDialog
          companyId={company.id}
          companyName={company.name}
          address={address}
          currency={currency}
          onClose={() => setOrdering(false)}
          onCreated={(id, number) => {
            setOrdering(false);
            refresh(`${number} created`);
            void navigate({ to: "/b2b/orders/$id", params: { id } });
          }}
        />
      ) : null}
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)} title="Remove this buyer?" description="Their account stays, without trade prices." confirmLabel="Remove" destructive pending={removeContact.isPending} onConfirm={() => removing && removeContact.mutate(removing)} />
    </PageContainer>
  );
}
