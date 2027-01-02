import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, ConfirmDialog, Field, Input, SectionCard, SimpleSelect, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSection, TableSkeleton, Textarea, toast } from "@bs/ui";
import { INDIAN_STATES } from "@bs/contracts/addresses";
import { client, orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { useAccess } from "../../lib/use-can.ts";
import { LABEL_STAGE, MODE_LABEL, sellerCode } from "./labels.ts";

type Selling = Awaited<ReturnType<typeof client.admin.marketplace.selling>>;
const paise = (rupeeText: string) => Math.round((Number(rupeeText) || 0) * 100);

/** Where each thing still to do is done, found by words in the message. */
const FIX_AT = [
  ["GSTIN", "/settings/business-details"],
  ["FSSAI", "/settings/business-details"],
  ["sell food", "/settings/business-details"],
  ["Settings > B2B", "/settings/b2b"],
  ["payment term", "/settings/b2b"],
  ["plan that includes", "/settings/plan-and-billing"],
  ["Install the Marketplace", "/apps"],
] as const;

const SELLER_STATUS = {
  pending: "Waiting for approval. Your products appear to other stores once approved.",
  approved: "Approved. Other stores can find your published lists.",
  rejected: "Not approved. Correct the details and save again.",
  suspended: "Selling is suspended.",
} as const;

export function SellingTab({ priceListId }: { priceListId: string | undefined }) {
  const query = useQuery(orpc.admin.marketplace.selling.queryOptions());
  if (query.isPending) return <TableSkeleton rows={4} columns={4} />;
  if (query.isError) return <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>;
  const data = query.data;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {data.missing.length > 0 ? (
        <Alert role="status">
          <p className="font-medium">Before you can publish:</p>
          <ul className="list-disc pl-5">
            {data.missing.map((m) => {
              const href = FIX_AT.find(([words]) => m.includes(words))?.[1];
              return <li key={m}>{href ? <Link to={href} className="underline underline-offset-2">{m}</Link> : m}</li>;
            })}
          </ul>
        </Alert>
      ) : null}
      {data.seller ? <Alert role="status">{SELLER_STATUS[data.seller.status]}{data.seller.reason ? ` Reason: ${data.seller.reason}` : ""} Seller ID {sellerCode(data.seller.storeNumber)}.</Alert> : null}
      {/* The profile comes first until it is saved: publishing waits for it. */}
      {data.seller ? null : <Profile seller={data.seller} />}
      <Requests data={data} />
      <LabelOrders data={data} />
      <Listings data={data} />
      <Publish data={data} priceListId={priceListId} />
      <ReviewReplies data={data} />
      {data.seller ? <Profile seller={data.seller} /> : null}
    </div>
  );
}

function useRefresh() {
  const queryClient = useQueryClient();
  return (message: string) => {
    toast.success(message);
    void queryClient.invalidateQueries({ queryKey: orpc.admin.marketplace.key() });
  };
}

function Profile({ seller }: { seller: Selling["seller"] }) {
  const refresh = useRefresh();
  const { can } = useAccess();
  const [displayName, setDisplayName] = useState(seller?.displayName ?? "");
  const [about, setAbout] = useState(seller?.about ?? "");
  const [city, setCity] = useState(seller?.city ?? "");
  const [state, setState] = useState(seller?.state ?? "");
  const save = useMutation({
    mutationFn: () => client.admin.marketplace.saveProfile({ displayName, about, city, state }),
    onSuccess: () => refresh("Seller profile saved"),
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <SectionCard title="Seller profile">
      <p className="mb-3 text-sm text-muted-foreground">What other stores see. Your phone, email and street address are not shown.</p>
      <form
        className="grid gap-3 sm:grid-cols-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (!state) toast.error("Choose your state");
          else save.mutate();
        }}
      >
        <Field id="mk-name" label="Business name">
          <Input id="mk-name" name="displayName" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required minLength={2} maxLength={120} autoComplete="organization" />
        </Field>
        <Field id="mk-city" label="City">
          <Input id="mk-city" name="city" value={city} onChange={(e) => setCity(e.target.value)} required minLength={2} maxLength={80} />
        </Field>
        <Field id="mk-state" label="State">
          <SimpleSelect id="mk-state" value={state} onChange={setState} options={INDIAN_STATES.map((s) => ({ value: s, label: s }))} />
        </Field>
        <div className="sm:col-span-3">
          <Field id="mk-about" label="About your business">
            <Textarea id="mk-about" name="about" value={about} onChange={(e) => setAbout(e.target.value)} maxLength={1000} rows={3} />
          </Field>
        </div>
        <div className="sm:col-span-3">
          <Button type="submit" size="sm" variant="outline" disabled={save.isPending || !can("settings.write")}>Save profile</Button>
        </div>
      </form>
    </SectionCard>
  );
}

function Publish({ data, priceListId }: { data: Selling; priceListId: string | undefined }) {
  const refresh = useRefresh();
  const { can } = useAccess();
  // A way already published starts from what was published, so publishing again never wipes its terms.
  // Opened from a price list: its own way if it is published, else a way not used yet, so nothing is replaced by surprise.
  const mine = data.listings.find((l) => l.priceListId === priceListId);
  const unused = (["wholesale", "private_label", "dropship"] as const).find((m) => !data.listings.some((l) => l.mode === m));
  const firstMode = mine?.mode ?? (priceListId ? (unused ?? "wholesale") : "wholesale");
  const published = data.listings.find((l) => l.mode === firstMode);
  const formOf = (l: Selling["listings"][number] | undefined) => {
    const rupeesOf = (p: number | undefined) => (p === undefined ? "" : String(p / 100));
    return {
      joinPolicy: l?.joinPolicy ?? ("open" as const),
      categoryCode: l?.categoryCode ?? "other",
      dispatchDays: String(l?.terms.dispatchDays ?? 3),
      returns: l?.terms.returns ?? "",
      cancellation: l?.terms.cancellation ?? "",
      requirements: l?.terms.notes ?? "",
      setupFee: rupeesOf(l?.terms.setupFee),
      productionDays: String(l?.terms.productionDays ?? ""),
      sameBase: rupeesOf(l?.terms.courier?.sameState.base),
      sameExtra: rupeesOf(l?.terms.courier?.sameState.perExtra),
      otherBase: rupeesOf(l?.terms.courier?.otherState.base),
      otherExtra: rupeesOf(l?.terms.courier?.otherState.perExtra),
      minDeposit: rupeesOf(l?.terms.minCourierDeposit),
    };
  };
  const [list, setList] = useState(priceListId ?? published?.priceListId ?? "");
  const [mode, setMode] = useState<"wholesale" | "private_label" | "dropship">(firstMode);
  const [form, setForm] = useState(() => formOf(published));
  // What was typed for each way is kept while switching between them.
  const drafts = useRef<Partial<Record<typeof mode, { form: typeof form; list: string }>>>({});
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const chooseMode = (next: "wholesale" | "private_label" | "dropship") => {
    drafts.current[mode] = { form, list };
    setMode(next);
    const existing = data.listings.find((l) => l.mode === next);
    // A way not filled in yet starts from what is on screen.
    const draft = drafts.current[next];
    setForm(draft?.form ?? (existing ? formOf(existing) : form));
    setList(draft?.list ?? existing?.priceListId ?? list);
  };
  const replaced = data.listings.find((l) => l.mode === mode && l.status === "published" && l.priceListId !== list);
  const { joinPolicy, categoryCode, dispatchDays, returns, cancellation, requirements, setupFee, productionDays } = form;
  const setJoinPolicy = set("joinPolicy"), setCategory = set("categoryCode"), setDispatchDays = set("dispatchDays"), setReturns = set("returns");
  const setCancellation = set("cancellation"), setRequirements = set("requirements"), setSetupFee = set("setupFee"), setProductionDays = set("productionDays");
  const top = useRef<HTMLDivElement>(null);
  // "Publish to marketplace" on a price list lands on the form, not the top of the tab.
  useEffect(() => {
    if (!priceListId) return;
    // After the tab has laid out, or the page's own scroll handling undoes it.
    const timer = setTimeout(() => top.current?.scrollIntoView({ block: "start" }), 150);
    return () => clearTimeout(timer);
  }, [priceListId]);
  const publish = useMutation({
    mutationFn: () =>
      client.admin.marketplace.publish({
        priceListId: list,
        mode,
        joinPolicy: joinPolicy as "open" | "request",
        categoryCode,
        terms: {
          dispatchDays: Number(dispatchDays) || 0,
          returns,
          cancellation,
          notes: mode === "private_label" ? requirements : "",
          ...(mode === "private_label" && setupFee ? { setupFee: Math.round(Number(setupFee) * 100) } : {}),
          ...(mode === "private_label" && productionDays ? { productionDays: Number(productionDays) } : {}),
          ...(mode === "dropship"
            ? {
                courier: { sameState: { base: paise(form.sameBase), perExtra: paise(form.sameExtra) }, otherState: { base: paise(form.otherBase), perExtra: paise(form.otherExtra) } },
                minCourierDeposit: paise(form.minDeposit),
              }
            : {}),
        },
      }),
    onSuccess: (r) => refresh(`Published ${r.products} ${r.products === 1 ? "product" : "products"}`),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const ready = data.missing.length === 0 && data.seller !== null && can("products.write");
  return (
    <div ref={top}>
    <SectionCard title="Publish a price list">
      <p className="mb-3 text-sm text-muted-foreground">
        Every product the list shows is published. Hide products on the price list itself. Publishing a way again replaces what was there. Your other price lists stay private.
      </p>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (!list) toast.error("Choose a price list");
          else publish.mutate();
        }}
      >
        <Field id="mk-list" label="Price list">
          <SimpleSelect id="mk-list" value={list} onChange={setList} options={data.priceLists.map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
        <Field id="mk-cat" label="Category">
          <SimpleSelect id="mk-cat" value={categoryCode} onChange={setCategory} options={data.categories.map((c) => ({ value: c.code, label: c.name }))} />
        </Field>
        <Field id="mk-mode" label="Sell it as">
          <SimpleSelect id="mk-mode" value={mode} onChange={(v) => chooseMode(v as "wholesale" | "private_label" | "dropship")} options={[{ value: "wholesale", label: MODE_LABEL.wholesale }, { value: "private_label", label: MODE_LABEL.private_label }, { value: "dropship", label: MODE_LABEL.dropship }]} />
        </Field>
        <Field id="mk-join" label="Who can join">
          <SimpleSelect id="mk-join" value={joinPolicy} onChange={setJoinPolicy} options={[{ value: "open", label: "Open: any verified store, at once" }, { value: "request", label: "On request: I approve first" }]} />
        </Field>
        <Field id="mk-days" label="Days to dispatch">
          <Input id="mk-days" name="dispatchDays" type="number" inputMode="numeric" min={0} max={90} value={dispatchDays} onChange={(e) => setDispatchDays(e.target.value)} />
        </Field>
        <div className="sm:col-span-2">
          <Field id="mk-returns" label="Returns, refunds and replacement">
            <Textarea id="mk-returns" name="returns" value={returns} onChange={(e) => setReturns(e.target.value)} maxLength={2000} rows={3} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field id="mk-cancel" label="Cancellation">
            <Textarea id="mk-cancel" name="cancellation" value={cancellation} onChange={(e) => setCancellation(e.target.value)} maxLength={2000} rows={2} />
          </Field>
        </div>
        {mode === "private_label" ? (
          <>
            <Field id="mk-setup" label="Label setup fee (₹)">
              <Input id="mk-setup" name="setupFee" type="number" inputMode="decimal" min={0} step="0.01" value={setupFee} onChange={(e) => setSetupFee(e.target.value)} />
            </Field>
            <Field id="mk-prod" label="Days to produce">
              <Input id="mk-prod" name="productionDays" type="number" inputMode="numeric" min={0} max={180} value={productionDays} onChange={(e) => setProductionDays(e.target.value)} />
            </Field>
            <div className="sm:col-span-2">
              <Field id="mk-req" label="Label sizes and requirements">
                <Textarea id="mk-req" name="requirements" rows={3} maxLength={2000} value={requirements} onChange={(e) => setRequirements(e.target.value)} />
              </Field>
            </div>
          </>
        ) : null}
        {mode === "dropship" ? (
          <fieldset className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-medium">Courier charges per parcel (₹)</legend>
            {(
              [
                ["sameBase", "Same state, up to 500 g", true],
                ["sameExtra", "Same state, each extra 500 g", true],
                ["otherBase", "Other states, up to 500 g", true],
                ["otherExtra", "Other states, each extra 500 g", true],
                ["minDeposit", "Courier balance you ask resellers to keep", false],
              ] as const
            ).map(([key, label, required]) => (
              <Field key={key} id={`mk-${key}`} label={label}>
                <Input id={`mk-${key}`} name={key} type="number" inputMode="decimal" min={0} step="0.01" required={required} value={form[key]} onChange={(e) => set(key)(e.target.value)} />
              </Field>
            ))}
          </fieldset>
        ) : null}
        {list && replaced ? (
          <p className="text-sm text-warning sm:col-span-2" role="status">
            Publishing replaces your {MODE_LABEL[mode].toLowerCase()} list "{replaced.priceListName}".
          </p>
        ) : null}
        <div>
          <Button type="submit" size="sm" disabled={!ready || publish.isPending}>Publish</Button>
          {data.seller === null ? <p className="mt-1 text-sm text-muted-foreground">Save your seller profile first.</p> : null}
        </div>
      </form>
    </SectionCard>
    </div>
  );
}

function Listings({ data }: { data: Selling }) {
  const refresh = useRefresh();
  const { can } = useAccess();
  const act = useMutation({
    mutationFn: async (input: { id: string; action: "sync" | "unpublish" }) => {
      if (input.action === "sync") await client.admin.marketplace.sync({ id: input.id });
      else await client.admin.marketplace.unpublish({ id: input.id });
    },
    onSuccess: () => refresh("Done"),
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (data.listings.length === 0) return null;
  return (
    <TableSection title="Published lists">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Way</TableHead>
            <TableHead>Price list</TableHead>
            <TableHead>Joining</TableHead>
            <TableHead className="text-right">Products</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.listings.map((l) => (
            <TableRow key={l.id}>
              <TableCell className="font-medium">{MODE_LABEL[l.mode]}</TableCell>
              <TableCell>{l.priceListName}</TableCell>
              <TableCell>{l.joinPolicy === "open" ? "Open" : "On request"}</TableCell>
              <TableCell className="text-right">{l.products}</TableCell>
              <TableCell>{l.status === "published" ? "Published" : "Not published"}</TableCell>
              <TableCell className="text-right">
                {can("products.write") && l.status === "published" ? (
                  <span className="inline-flex gap-2">
                    <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: l.id, action: "sync" })}>Sync now</Button>
                    <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: l.id, action: "unpublish" })}>Unpublish</Button>
                  </span>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableSection>
  );
}

function Requests({ data }: { data: Selling }) {
  const refresh = useRefresh();
  const { can } = useAccess();
  const [blocking, setBlocking] = useState<{ id: string; name: string } | null>(null);
  const decide = useMutation({
    mutationFn: (input: { id: string; decision: "approve" | "reject" | "block" }) => client.admin.marketplace.decide(input),
    onSuccess: () => {
      setBlocking(null);
      refresh("Saved");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (data.requests.length === 0) return null;
  return (
    <TableSection title="Resellers">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Business</TableHead>
            <TableHead>Contact</TableHead>
            <TableHead>Way</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.requests.map((r) => (
            <TableRow key={r.id}>
              <TableCell>
                <span className="font-medium">{r.resellerName}</span>
                <span className="block text-muted-foreground">{[r.resellerState, r.resellerGstin].filter(Boolean).join(" · ")}</span>
                {r.existingCompany ? <span className="block text-warning">Same GSTIN as your company "{r.existingCompany}". Approving links them.</span> : null}
              </TableCell>
              <TableCell>{r.contactEmail}</TableCell>
              <TableCell>{MODE_LABEL[r.mode]}</TableCell>
              <TableCell>{r.status === "requested" ? "Asking to join" : r.status === "active" ? "Joined" : "Blocked"}</TableCell>
              <TableCell className="text-right">
                {can("customers.write") && r.status !== "blocked" ? (
                  <span className="inline-flex gap-2">
                    {r.status === "requested" ? (
                      <>
                        <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: "approve" })}>Approve</Button>
                        <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: "reject" })}>Decline</Button>
                      </>
                    ) : null}
                    <Button size="sm" variant="outline" onClick={() => setBlocking({ id: r.id, name: r.resellerName })}>Block</Button>
                  </span>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ConfirmDialog
        open={blocking !== null}
        onOpenChange={(open) => !open && setBlocking(null)}
        title={`Block ${blocking?.name ?? "this reseller"}?`}
        description="Their company is set to inactive, so they lose your trade prices. This cannot be undone here yet."
        confirmLabel="Block"
        destructive
        pending={decide.isPending}
        onConfirm={() => blocking && decide.mutate({ id: blocking.id, decision: "block" })}
      />
    </TableSection>
  );
}

function ReviewReplies({ data }: { data: Selling }) {
  const refresh = useRefresh();
  const { can } = useAccess();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const reply = useMutation({
    mutationFn: (input: { id: string; reply: string }) => client.admin.marketplace.reply(input),
    onSuccess: () => refresh("Reply saved"),
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (data.reviews.length === 0) return null;
  return (
    <SectionCard title={`Reviews · ${data.average} out of 5`}>
      <ul className="grid gap-4 text-sm">
        {data.reviews.map((r) => (
          <li key={r.id}>
            <span className="font-medium">{r.rating} out of 5</span> · {r.resellerName}
            {r.body ? <p className="whitespace-pre-line">{r.body}</p> : null}
            {can("customers.write") ? (
              <form
                className="mt-2 flex flex-wrap items-end gap-2"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  reply.mutate({ id: r.id, reply: drafts[r.id] ?? r.reply ?? "" });
                }}
              >
                <div className="min-w-56 flex-1">
                  <Field id={`mk-reply-${r.id}`} label="Your reply">
                    <Input id={`mk-reply-${r.id}`} name="reply" maxLength={1000} value={drafts[r.id] ?? r.reply ?? ""} onChange={(e) => setDrafts({ ...drafts, [r.id]: e.target.value })} />
                  </Field>
                </div>
                <Button type="submit" size="sm" variant="outline" disabled={reply.isPending}>Save reply</Button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

function LabelOrders({ data }: { data: Selling }) {
  const sellerId = data.sellerId;
  if (data.labelOrders.length === 0) return null;
  return (
    <TableSection title="Private label orders">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Order</TableHead>
            <TableHead>Reseller</TableHead>
            <TableHead>Label</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.labelOrders.map((o) => (
            <TableRow key={o.b2bOrderId}>
              <TableCell>
                <Link to="/apps/marketplace/label/$sellerId/$orderId" params={{ sellerId, orderId: o.b2bOrderId }} className="font-medium underline">{o.number}</Link>
              </TableCell>
              <TableCell>{o.resellerName}</TableCell>
              <TableCell>{LABEL_STAGE[o.status ?? ""] ?? "Waiting for the label"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableSection>
  );
}
