import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Button, Field, Input, Label, PageSkeleton, SimpleSelect, toast } from "@bs/ui";
import { validateFssai, type ComplianceKind, type ComplianceView } from "@bs/contracts";
import { validateGstin } from "@bs/contracts/gst-validation";
import { SettingsCard, SettingsNote, SettingsPageFrame } from "../../../components/settings/settings-page.tsx";
import { client, orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { INDIAN_STATES } from "@bs/contracts/addresses";

export const Route = createFileRoute("/_store/settings/business-details")({
  pendingComponent: () => <PageSkeleton />,
  component: BusinessDetailsPage,
});

const TITLE = "GSTIN and FSSAI";
const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

/** Business registration details for stores in India (ADR-077). Nothing here stops the store from selling. */
function BusinessDetailsPage() {
  const query = useQuery(orpc.admin.compliance.get.queryOptions());
  const queryClient = useQueryClient();
  const food = useMutation(orpc.admin.compliance.setSellsFood.mutationOptions());
  const [localFood, setLocalFood] = useState<boolean | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.admin.compliance.get.key() });

  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    return (
      <SettingsPageFrame title={TITLE}>
        <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>
      </SettingsPageFrame>
    );
  }
  const data = query.data;
  if (!data.applies) {
    return (
      <SettingsPageFrame title={TITLE}>
        <p className="text-sm text-muted-foreground">These details are only asked from stores in India.</p>
      </SettingsPageFrame>
    );
  }

  const shownFood = localFood ?? data.sellsFood;
  const answer = (sellsFood: boolean) => {
    const prev = shownFood;
    setLocalFood(sellsFood);
    food.mutate(
      { sellsFood },
      {
        onSuccess: () => void refresh(),
        onError: (e) => {
          setLocalFood(prev);
          toast.error(errorMessage(e));
        },
      },
    );
  };

  return (
    <SettingsPageFrame title={TITLE}>
      {data.actionNeeded ? (
        <SettingsNote tone="warning">Please complete these details by {longDate(data.submitBy)}. Your store keeps selling as usual.</SettingsNote>
      ) : null}
      <SettingsCard title="Do you sell food?" description="Food sellers in India need an FSSAI registration or licence.">
        <fieldset className="flex gap-6 text-sm text-foreground">
          <legend className="sr-only">Do you sell food?</legend>
          {[true, false].map((v) => (
            <label key={String(v)} className="flex items-center gap-2">
              <input type="radio" name="sellsFood" className="size-4 accent-brand" checked={shownFood === v} onChange={() => answer(v)} />
              {v ? "Yes" : "No"}
            </label>
          ))}
        </fieldset>
      </SettingsCard>
      <DocumentCard kind="gst" data={data} onSaved={refresh} />
      {shownFood ? <DocumentCard kind="fssai" data={data} onSaved={refresh} /> : null}
    </SettingsPageFrame>
  );
}

const STATUS_TEXT = { pending: "Waiting for review", verified: "Verified", rejected: "Not accepted" } as const;

const ALLOWED_MIMES = new Set(["application/pdf", "image/jpeg", "image/png"]);
const MAX_CERT_BYTES = 5 * 1024 * 1024;

function DocumentCard({ kind, data, onSaved }: { kind: ComplianceKind; data: ComplianceView; onSaved: () => Promise<void> }) {
  const current = kind === "gst" ? data.gst : data.fssai;
  const required = kind === "gst" ? data.gstRequired : data.fssaiRequired;
  const [number, setNumber] = useState(current?.number ?? (kind === "gst" ? (data.suggested.gstin ?? "") : ""));
  const [legalName, setLegalName] = useState(current?.legalName ?? data.suggested.legalName ?? "");
  const [state, setState] = useState(current?.state ?? "");
  const [fssaiType, setFssaiType] = useState<"registration" | "licence" | "">(current?.fssaiType ?? "");
  const [expiresOn, setExpiresOn] = useState(current?.expiresOn ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const id = (name: string) => `${kind}-${name}`;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0] ?? null;
    if (!picked) {
      setFile(null);
      return;
    }
    if (!ALLOWED_MIMES.has(picked.type)) {
      e.target.value = "";
      setFile(null);
      setErrors((prev) => ({ ...prev, file: "Choose a PDF, JPG or PNG file." }));
      return;
    }
    if (picked.size > MAX_CERT_BYTES) {
      e.target.value = "";
      setFile(null);
      setErrors((prev) => ({ ...prev, file: "The file must be 5 MB or smaller." }));
      return;
    }
    setFile(picked);
    setErrors((prev) => ({ ...prev, file: "" }));
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const next: Record<string, string> = {};
    const cleanNum = number.replace(/\s+/g, "").toUpperCase();
    if (kind === "gst") {
      if (!legalName.trim()) next.name = "Enter the legal name on the certificate.";
      if (!state.trim()) next.state = "Select the state of registration.";
      const check = validateGstin(cleanNum, state.trim() || undefined);
      if (!check.valid) next.number = check.error ?? "Enter a valid 15-character GSTIN.";
    } else {
      const check = validateFssai(cleanNum, fssaiType, expiresOn);
      if (!check.valid) next[check.field] = check.error;
    }
    if (!file) next.file = "Choose a PDF, JPG or PNG file.";
    else if (!ALLOWED_MIMES.has(file.type)) next.file = "Choose a PDF, JPG or PNG file.";
    else if (file.size > MAX_CERT_BYTES) next.file = "The file must be 5 MB or smaller.";

    setErrors(next);
    if (Object.values(next).some(Boolean) || !file) return;

    const mime = file.type as "application/pdf" | "image/jpeg" | "image/png";
    setBusy(true);
    try {
      const upload = await client.admin.compliance.requestUpload({ kind, mime, bytes: file.size });
      const put = await fetch(upload.uploadUrl, { method: "PUT", headers: upload.headers, body: file });
      if (!put.ok) throw new Error("The file could not be uploaded. Try again");
      await client.admin.compliance.submit({
        kind,
        number: cleanNum,
        certificateKey: upload.key,
        ...(kind === "gst" ? { legalName: legalName.trim(), state } : { ...(fssaiType ? { fssaiType } : {}), ...(expiresOn ? { expiresOn } : {}) }),
      });
      toast.success("Sent for review");
      setFile(null);
      await onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function view() {
    try {
      const { url } = await client.admin.compliance.certificateUrl({ kind });
      window.open(url, "_blank", "noopener");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <SettingsCard title={kind === "gst" ? "GSTIN" : "FSSAI"} description={required ? "Required for your store." : "Optional for your store."}>
      {current ? (
        <div className="mb-4 space-y-1 text-sm">
          <p className="text-foreground">
            <strong>{STATUS_TEXT[current.status]}</strong>
            {current.expired ? " · expired" : ""}: {current.number}
          </p>
          {current.rejectionReason ? <p role="alert" className="text-destructive">{current.rejectionReason}</p> : null}
          <Button type="button" variant="outline" size="sm" onClick={() => void view()}>View certificate</Button>
        </div>
      ) : null}
      <form onSubmit={(e) => void submit(e)} noValidate className="grid items-start gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={id("number")}>{kind === "gst" ? "GSTIN (15 characters)" : "FSSAI number (14 digits)"}</Label>
          <Input id={id("number")} required autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} inputMode={kind === "gst" ? "text" : "numeric"} maxLength={kind === "gst" ? 15 : 14} value={number} aria-invalid={Boolean(errors.number) || undefined} onChange={(e) => { setNumber(e.target.value); setErrors((prev) => ({ ...prev, number: "" })); }} />
          {errors.number ? <p role="alert" className="text-xs text-destructive">{errors.number}</p> : null}
        </div>
        {kind === "gst" ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor={id("name")}>Legal name on the certificate</Label>
              <Input id={id("name")} required autoComplete="organization" value={legalName} aria-invalid={Boolean(errors.name) || undefined} onChange={(e) => { setLegalName(e.target.value); setErrors((prev) => ({ ...prev, name: "" })); }} />
              {errors.name ? <p role="alert" className="text-xs text-destructive">{errors.name}</p> : null}
            </div>
            <Field id={id("state")} label="State of registration">
              <SimpleSelect id={id("state")} value={state} placeholder="Select state" onChange={(v) => { setState(v); setErrors((prev) => ({ ...prev, state: "" })); }} options={INDIAN_STATES.map((s) => ({ value: s, label: s }))} />
              {errors.state ? <p role="alert" className="text-xs text-destructive">{errors.state}</p> : null}
            </Field>
          </>
        ) : (
          <>
            <Field id={id("type")} label="Type">
              <SimpleSelect id={id("type")} value={fssaiType} placeholder="Registration or licence" onChange={(v) => { setFssaiType(v as "registration" | "licence"); setErrors((prev) => ({ ...prev, type: "" })); }} options={[{ value: "registration", label: "Registration" }, { value: "licence", label: "Licence" }]} />
              {errors.type ? <p role="alert" className="text-xs text-destructive">{errors.type}</p> : null}
            </Field>
            <div className="space-y-1.5">
              <Label htmlFor={id("expiry")}>Valid until</Label>
              <Input id={id("expiry")} type="date" required value={expiresOn} aria-invalid={Boolean(errors.expiry) || undefined} onChange={(e) => { setExpiresOn(e.target.value); setErrors((prev) => ({ ...prev, expiry: "" })); }} />
              {errors.expiry ? <p role="alert" className="text-xs text-destructive">{errors.expiry}</p> : null}
            </div>
          </>
        )}
        <div className="space-y-1.5">
          <Label htmlFor={id("file")}>Certificate (PDF, JPG or PNG, up to 5 MB)</Label>
          <Input id={id("file")} type="file" required accept="application/pdf,image/jpeg,image/png" aria-invalid={Boolean(errors.file) || undefined} onChange={handleFileChange} />
          {errors.file ? <p role="alert" className="text-xs text-destructive">{errors.file}</p> : null}
        </div>
        <Button type="submit" disabled={busy} className="justify-self-start md:col-span-2">{busy ? "Sending…" : current ? "Submit again" : "Submit for review"}</Button>
      </form>
    </SettingsCard>
  );
}
