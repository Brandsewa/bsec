import { useState, type FormEvent } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, ConfirmDialog, Field, Input, PageContainer, PageHeader, PageSkeleton, SectionCard, Textarea, toast } from "@bs/ui";
import { client, orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { useAccess } from "../../../lib/use-can.ts";
import { rupees } from "../../../components/marketplace/labels.ts";

export const Route = createFileRoute("/_store/apps/marketplace_/label/$sellerId/$orderId")({
  pendingComponent: () => <PageSkeleton />,
  component: LabelPage,
});

type Label = Awaited<ReturnType<typeof client.admin.marketplace.label>>;
type Ref = { sellerId: string; b2bOrderId: string };

const STATUS = {
  label_sent: "Label sent. Waiting for the seller's proof.",
  proof_sent: "Proof ready to check.",
  changes_asked: "Changes asked. Waiting for a new proof.",
  approved: "Proof approved. Production can start.",
  in_production: "In production.",
  ready: "Ready to dispatch.",
} as const;

const MIMES = ["application/pdf", "image/jpeg", "image/png"] as const;
const MAX_BYTES = 5 * 1024 * 1024;

/** Uploads each file straight to private storage and returns what the server needs to check it. */
async function upload(ref: Ref, files: File[]) {
  const out: { key: string; name: string }[] = [];
  for (const file of files) {
    if (!(MIMES as readonly string[]).includes(file.type) || file.size > MAX_BYTES) throw new Error(`${file.name}: use a PDF, JPG or PNG of 5 MB or less`);
    const made = await client.admin.marketplace.labelUpload({ ...ref, mime: file.type as (typeof MIMES)[number], bytes: file.size });
    const res = await fetch(made.uploadUrl, { method: "PUT", headers: made.headers, body: file });
    if (!res.ok) throw new Error(`${file.name} could not be uploaded`);
    out.push({ key: made.key, name: file.name });
  }
  return out;
}

function LabelPage() {
  const { sellerId, orderId } = Route.useParams();
  const ref = { sellerId, b2bOrderId: orderId };
  const query = useQuery(orpc.admin.marketplace.label.queryOptions({ input: ref }));
  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    return (
      <PageContainer size="full">
        <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>
        <Link to="/apps/marketplace" className="text-sm underline">Back to Marketplace</Link>
      </PageContainer>
    );
  }
  const data = query.data;
  const job = data.job;
  return (
    <PageContainer size="full">
      <PageHeader title={`Private label · ${data.number}`} description={`${data.role === "seller" ? "Reseller" : "Seller"}: ${data.otherName}`} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        <Alert role="status">
          {job ? STATUS[job.status] : data.role === "seller" ? "Waiting for the reseller to send the label." : "Send your label so the seller can make a proof."}
          {job && ["approved", "in_production", "ready"].includes(job.status) ? "" : " The order cannot be dispatched until the proof is approved."}
        </Alert>
        <SectionCard title="The seller's requirements">
          <p className="whitespace-pre-line text-sm">{data.requirements || "Not stated."}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Setup fee: {data.setupFee ? `${rupees(data.setupFee)} (added to the sales order)` : "none stated"} · Production: {data.productionDays ? `${data.productionDays} days` : "not stated"}
          </p>
        </SectionCard>
        {job ? (
          <SectionCard title={`Label: ${job.brandName}`}>
            <p className="text-sm">{job.contactLine}</p>
            <p className="whitespace-pre-line text-sm">{job.notes}</p>
            <Files label="Artwork" refs={ref} files={job.artwork} />
          </SectionCard>
        ) : null}
        {job && job.proof.length > 0 ? (
          <SectionCard title={`Proof, version ${job.proofVersion}`}>
            {job.proofNote ? <p className="whitespace-pre-line text-sm">{job.proofNote}</p> : null}
            <Files label="Proof files" refs={ref} files={job.proof} />
            {job.changeNote ? <p className="mt-2 text-sm text-warning">Changes asked: {job.changeNote}</p> : null}
            {data.role === "reseller" && job.status === "proof_sent" ? <Decide refs={ref} version={job.proofVersion} /> : null}
          </SectionCard>
        ) : null}
        {data.role === "reseller" && (!job || ["label_sent", "changes_asked", "proof_sent"].includes(job.status)) ? <LabelForm refs={ref} job={job} /> : null}
        {data.role === "seller" && job ? <SellerActions refs={ref} status={job.status} /> : null}
      </div>
    </PageContainer>
  );
}

function useRefresh() {
  const queryClient = useQueryClient();
  return (message: string) => {
    toast.success(message);
    void queryClient.invalidateQueries({ queryKey: orpc.admin.marketplace.key() });
  };
}

function Files({ label, refs, files }: { label: string; refs: Ref; files: { key: string; name: string }[] }) {
  async function open(key: string) {
    // Opened before the request so the browser does not block it as a pop-up.
    const tab = window.open("", "_blank");
    try {
      const { url } = await client.admin.marketplace.labelFile({ ...refs, key });
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      }
    } catch (e) {
      tab?.close();
      toast.error(errorMessage(e));
    }
  }
  if (files.length === 0) return <p className="mt-2 text-sm text-muted-foreground">{label}: none</p>;
  return (
    <ul className="mt-2 text-sm" aria-label={label}>
      {files.map((f) => (
        <li key={f.key}>
          <button type="button" className="underline" onClick={() => void open(f.key)}>{f.name}</button>
        </li>
      ))}
    </ul>
  );
}

function LabelForm({ refs, job }: { refs: Ref; job: Label["job"] }) {
  const refresh = useRefresh();
  const { can } = useAccess();
  const [brandName, setBrandName] = useState(job?.brandName ?? "");
  const [contactLine, setContactLine] = useState(job?.contactLine ?? "");
  const [notes, setNotes] = useState(job?.notes ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const send = useMutation({
    mutationFn: async () => client.admin.marketplace.labelSubmit({ ...refs, brandName, contactLine, notes, artwork: files.length ? await upload(refs, files) : (job?.artwork ?? []) }),
    onSuccess: () => refresh("Label sent to the seller"),
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <SectionCard title={job ? "Change your label" : "Your label"}>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <Field id="pl-brand" label="Brand name on the pack">
          <Input id="pl-brand" name="brandName" required maxLength={100} value={brandName} onChange={(e) => setBrandName(e.target.value)} />
        </Field>
        <Field id="pl-contact" label="Customer care line">
          <Input id="pl-contact" name="contactLine" maxLength={200} value={contactLine} onChange={(e) => setContactLine(e.target.value)} />
        </Field>
        <div className="sm:col-span-2">
          <Field id="pl-notes" label="Instructions">
            <Textarea id="pl-notes" name="notes" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field id="pl-art" label="Artwork (PDF, JPG or PNG, 5 MB each, up to 6)">
            <Input id="pl-art" name="artwork" type="file" multiple accept={MIMES.join(",")} onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 6))} />
          </Field>
          {job?.artwork.length ? <p className="mt-1 text-sm text-muted-foreground">Choosing files replaces the ones sent before.</p> : null}
        </div>
        <div>
          <Button type="submit" size="sm" disabled={send.isPending || !can("products.write")}>Send label</Button>
        </div>
      </form>
    </SectionCard>
  );
}

function Decide({ refs, version }: { refs: Ref; version: number }) {
  const refresh = useRefresh();
  const { can } = useAccess();
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const decide = useMutation({
    mutationFn: (decision: "approve" | "changes") => client.admin.marketplace.labelDecide({ ...refs, version, decision, note }),
    onSuccess: (_, decision) => {
      setConfirming(false);
      refresh(decision === "approve" ? "Proof approved" : "Changes sent to the seller");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!can("products.write")) return null;
  return (
    <div className="mt-4 grid gap-3">
      <Field id="pl-change" label="What should change? (only if you ask for changes)">
        <Textarea id="pl-change" name="note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={decide.isPending} onClick={() => setConfirming(true)}>Approve proof</Button>
        <Button type="button" size="sm" variant="outline" disabled={decide.isPending} onClick={() => (note.trim() ? decide.mutate("changes") : toast.error("Say what to change"))}>Ask for changes</Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Approve this proof?"
        description="The seller will print what you see. Check the brand, weight, price, dates and licence numbers. This cannot be undone."
        confirmLabel="Approve"
        pending={decide.isPending}
        onConfirm={() => decide.mutate("approve")}
      />
    </div>
  );
}

function SellerActions({ refs, status }: { refs: Ref; status: keyof typeof STATUS }) {
  const refresh = useRefresh();
  const { can } = useAccess();
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState("");
  const proof = useMutation({
    mutationFn: async () => client.admin.marketplace.labelProof({ b2bOrderId: refs.b2bOrderId, note, files: await upload(refs, files) }),
    onSuccess: () => refresh("Proof sent to the reseller"),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const stage = useMutation({
    mutationFn: (next: "in_production" | "ready") => client.admin.marketplace.labelProduction({ b2bOrderId: refs.b2bOrderId, stage: next }),
    onSuccess: () => refresh("Saved"),
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!can("orders.write")) return null;
  if (status === "approved" || status === "in_production") {
    return (
      <div>
        <Button size="sm" disabled={stage.isPending} onClick={() => stage.mutate(status === "approved" ? "in_production" : "ready")}>
          {status === "approved" ? "Start production" : "Mark ready to dispatch"}
        </Button>
      </div>
    );
  }
  if (status === "ready") return null;
  return (
    <SectionCard title="Send a proof">
      <form
        className="grid gap-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (files.length === 0) toast.error("Attach the proof");
          else proof.mutate();
        }}
      >
        <Field id="pl-proof" label="Proof files (PDF, JPG or PNG, 5 MB each)">
          <Input id="pl-proof" name="proof" type="file" multiple required accept={MIMES.join(",")} onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 6))} />
        </Field>
        <Field id="pl-proof-note" label="Note to the reseller">
          <Textarea id="pl-proof-note" name="note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div>
          <Button type="submit" size="sm" disabled={proof.isPending}>Send proof</Button>
        </div>
      </form>
    </SectionCard>
  );
}
