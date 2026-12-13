import { useMemo, useRef, useState } from "react";
import { Download, FileText, KeyRound, Link2, MessageSquare, Pencil, Plus, RefreshCw, Trash2, Upload } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, InfoTip, Input, Progress, Switch, Textarea, toast } from "@bs/ui";
import type { DigitalAsset, DigitalProductOverrides } from "@bs/contracts/digital";
import { DIGITAL_MAX_ACCESS_DAYS, DIGITAL_MAX_DOWNLOAD_LIMIT } from "@bs/contracts/digital";
import type { PolicyBlock } from "@bs/contracts";
import PolicyRichEditor from "../policy-rich-editor.tsx";
import { errorMessage } from "../../lib/errors.ts";
import { client, orpc } from "../../lib/orpc.ts";

function formatBytes(n: number): string {
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

/** PUT with progress: fetch cannot report upload progress, XMLHttpRequest can. */
function putWithProgress(url: string, file: File, headers: Record<string, string>, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("The upload was refused by storage. Please try again.")));
    xhr.onerror = () => reject(new Error("The upload was interrupted. Check your connection and try again."));
    xhr.send(file);
  });
}

const KIND_ICON = { file: FileText, link: Link2, message: MessageSquare, license: KeyRound } as const;

export function DigitalFilesCard({ productId }: { productId: string }) {
  const queryClient = useQueryClient();
  const assets = useQuery(orpc.admin.digital.listAssets.queryOptions({ input: { productId } }));
  const usage = useQuery(orpc.admin.digital.usage.queryOptions());
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: orpc.admin.digital.key() });
  };

  const fileInput = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<string | null>(null);
  const [progress, setProgress] = useState<{ name: string; pct: number } | null>(null);
  const [addKind, setAddKind] = useState<"link" | "message" | "license" | null>(null);
  const [editing, setEditing] = useState<DigitalAsset | null>(null);
  const [keysFor, setKeysFor] = useState<DigitalAsset | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DigitalAsset | null>(null);
  const [confirmNotify, setConfirmNotify] = useState(false);

  async function upload(file: File) {
    const replaceAssetId = replaceTarget.current ?? undefined;
    replaceTarget.current = null;
    setProgress({ name: file.name, pct: 0 });
    try {
      const ticket = await client.admin.digital.requestUpload({ productId, variantId: null, ...(replaceAssetId ? { replaceAssetId } : {}), filename: file.name, mime: file.type || "application/octet-stream", bytes: file.size });
      await putWithProgress(ticket.uploadUrl, file, ticket.headers, (pct) => setProgress({ name: file.name, pct }));
      await client.admin.digital.finalizeUpload({ assetId: ticket.assetId });
      toast.success(replaceAssetId ? "File replaced. Buyers get the new version." : "File added");
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setProgress(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const remove = useMutation(
    orpc.admin.digital.deleteAsset.mutationOptions({
      onSuccess: () => {
        toast.success("Removed");
        setPendingDelete(null);
        refresh();
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );
  const notify = useMutation(
    orpc.admin.digital.notifyBuyers.mutationOptions({
      onSuccess: (r) => {
        toast.success(r.queued === 0 ? "No buyers have live access to this product" : `Email queued for ${r.queued} buyer${r.queued === 1 ? "" : "s"}`);
        setConfirmNotify(false);
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );

  const items = assets.data?.items.filter((a) => a.status === "active") ?? [];
  const uploadsAvailable = usage.data?.uploadsAvailable ?? true;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base font-semibold">Files and access</CardTitle>
        <CardDescription>What the buyer gets after paying. Files are private and only reachable from their account.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {items.length === 0 ? <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">Nothing to deliver yet. Add a file, a link, a message or licence keys. A product with nothing to deliver cannot be bought.</p> : null}
        <ul className="grid grid-cols-1 gap-2">
          {items.map((a) => {
            const Icon = KIND_ICON[a.kind];
            return (
              <li key={a.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{a.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {a.kind === "file" ? `${a.filename ?? ""} · ${formatBytes(a.bytes)} · version ${a.version}` : null}
                      {a.kind === "link" ? `${a.linkMode === "redirect" ? "Sent after payment · " : ""}${a.url ?? ""}` : null}
                      {a.kind === "message" ? (a.body ?? "").slice(0, 80) : null}
                      {a.kind === "license" ? `${a.keysAvailable ?? 0} of ${a.keysTotal ?? 0} keys left` : null}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {a.kind === "license" && (a.keysAvailable ?? 0) < 5 ? <Badge variant="destructive">{(a.keysAvailable ?? 0) === 0 ? "Sold out" : "Running low"}</Badge> : null}
                  {a.kind === "license" ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => setKeysFor(a)}>
                      Add keys
                    </Button>
                  ) : null}
                  {a.kind === "file" ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={progress !== null || !uploadsAvailable}
                      onClick={() => {
                        replaceTarget.current = a.id;
                        fileInput.current?.click();
                      }}
                    >
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                      Replace
                    </Button>
                  ) : null}
                  {a.kind === "link" || a.kind === "message" ? (
                    <Button type="button" variant="ghost" size="icon" aria-label={`Edit ${a.name}`} onClick={() => setEditing(a)}>
                      <Pencil className="h-4 w-4" aria-hidden />
                    </Button>
                  ) : null}
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${a.name}`} onClick={() => setPendingDelete(a)}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>

        {progress ? (
          <div className="grid gap-1.5" role="status" aria-live="polite">
            <p className="text-sm text-foreground">
              Uploading {progress.name}… {progress.pct}%
            </p>
            <Progress value={progress.pct} />
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <input
            ref={fileInput}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose a file to sell"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={progress !== null || !uploadsAvailable}
            onClick={() => {
              replaceTarget.current = null;
              fileInput.current?.click();
            }}
          >
            <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Upload a file
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setAddKind("link")}>
            <Link2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Add a link
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setAddKind("message")}>
            <MessageSquare className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Add a message
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setAddKind("license")}>
            <KeyRound className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Add licence keys
          </Button>
          {items.some((a) => a.kind === "file") ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmNotify(true)}>
              <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Tell buyers it was updated
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          {!uploadsAvailable ? "File uploads are not switched on for this platform yet, so use a link for now. " : usage.data ? `Upload PDFs, EPUBs, Office documents, images, text and CSV files, up to ${formatBytes(usage.data.maxFileMb * 1024 * 1024)} each on your plan. ` : ""}
          Design files, archives (zip), audio, video, large files and programs are not uploaded here: put them on Google Drive, Dropbox or a similar service, set sharing to "anyone with the link", and add the address with "Add a link".
        </p>

        <TermsForm productId={productId} overrides={assets.data?.overrides ?? {}} onSaved={refresh} />
      </CardContent>

      {addKind ? <AssetDialog productId={productId} kind={addKind} onClose={() => setAddKind(null)} onDone={refresh} /> : null}
      {editing && (editing.kind === "link" || editing.kind === "message") ? <AssetDialog productId={productId} kind={editing.kind} asset={editing} onClose={() => setEditing(null)} onDone={refresh} /> : null}
      {keysFor ? <AddKeysDialog asset={keysFor} onClose={() => setKeysFor(null)} onDone={refresh} /> : null}
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(o) => !o && setPendingDelete(null)}
        title={`Remove ${pendingDelete?.name ?? "this item"}?`}
        description="Buyers who already own this product lose access to this item. Their downloads history is kept."
        confirmLabel="Remove"
        destructive
        pending={remove.isPending}
        onConfirm={() => pendingDelete && remove.mutate({ id: pendingDelete.id })}
      />
      <ConfirmDialog
        open={confirmNotify}
        onOpenChange={setConfirmNotify}
        title="Email buyers about the update?"
        description="Everyone with live access to this product gets one email saying the files changed. Use it after replacing a file."
        confirmLabel="Send email"
        pending={notify.isPending}
        onConfirm={() => notify.mutate({ productId })}
      />
    </Card>
  );
}

function TermsForm({ productId, overrides, onSaved }: { productId: string; overrides: DigitalProductOverrides; onSaved: () => void }) {
  const settings = useQuery(orpc.admin.digital.getSettings.queryOptions());
  const [state, setState] = useState<DigitalProductOverrides>(overrides);
  const dirty = JSON.stringify(state) !== JSON.stringify(overrides);
  const save = useMutation(
    orpc.admin.digital.setProductTerms.mutationOptions({
      onSuccess: () => {
        toast.success("Access terms saved");
        onSaved();
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );
  const storeLimit = settings.data?.defaultDownloadLimit ?? 5;
  const storeDays = settings.data?.defaultAccessDays ?? null;
  const custom = state.downloadLimit !== undefined || state.unlimitedDownloads !== undefined || state.accessDays !== undefined || state.lifetimeAccess !== undefined;
  return (
    <div className="grid gap-3 rounded-lg border border-border p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm font-medium text-foreground">
          Use different limits for this product
          <InfoTip>Off: the store defaults apply ({storeLimit === null ? "unlimited downloads" : `${storeLimit} downloads per file`}, {storeDays === null ? "access never expires" : `${storeDays} days of access`}). Change the defaults in Settings, Digital products.</InfoTip>
        </span>
        <Switch aria-label="Use different limits for this product" checked={custom} onCheckedChange={(on) => setState(on ? { downloadLimit: storeLimit ?? 5, accessDays: storeDays ?? undefined } : {})} />
      </div>
      {custom ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label className="flex items-center justify-between text-sm text-foreground" htmlFor="dp-limit">
              Downloads per file
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                Unlimited
                <Switch aria-label="Unlimited downloads" checked={state.unlimitedDownloads === true} onCheckedChange={(v) => setState((s) => ({ ...s, unlimitedDownloads: v ? true : undefined, downloadLimit: v ? undefined : (storeLimit ?? 5) }))} />
              </span>
            </label>
            <Input id="dp-limit" type="number" inputMode="numeric" min={1} max={DIGITAL_MAX_DOWNLOAD_LIMIT} disabled={state.unlimitedDownloads === true} value={state.downloadLimit ?? ""} onChange={(e) => setState((s) => ({ ...s, downloadLimit: e.target.value === "" ? undefined : Math.max(1, Math.min(DIGITAL_MAX_DOWNLOAD_LIMIT, Number(e.target.value))) }))} />
          </div>
          <div className="grid gap-1.5">
            <label className="flex items-center justify-between text-sm text-foreground" htmlFor="dp-days">
              Days of access
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                Forever
                <Switch aria-label="Access never expires" checked={state.lifetimeAccess === true} onCheckedChange={(v) => setState((s) => ({ ...s, lifetimeAccess: v ? true : undefined, accessDays: v ? undefined : (storeDays ?? 365) }))} />
              </span>
            </label>
            <Input id="dp-days" type="number" inputMode="numeric" min={1} max={DIGITAL_MAX_ACCESS_DAYS} disabled={state.lifetimeAccess === true} value={state.accessDays ?? ""} onChange={(e) => setState((s) => ({ ...s, accessDays: e.target.value === "" ? undefined : Math.max(1, Math.min(DIGITAL_MAX_ACCESS_DAYS, Number(e.target.value))) }))} />
          </div>
        </div>
      ) : null}
      {dirty ? (
        <div>
          <Button type="button" size="sm" disabled={save.isPending} onClick={() => save.mutate({ productId, overrides: state })}>
            {save.isPending ? "Saving…" : "Save access terms"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

const ADD_COPY = {
  link: {
    title: "Add a link",
    hint: "A web address the buyer receives after paying: a private video, a community invite, a Google Drive folder, your own thank-you page. Add as many links as you like, each with its own name.",
  },
  message: {
    title: "Add a message",
    hint: "Formatted text shown to the buyer on the order page and in their downloads: instructions, a thank-you, steps with links.",
  },
  license: { title: "Add licence keys", hint: "Create the pool here, then paste your keys. Each buyer gets one key; it is shown in their account and never sent by email." },
} as const;

/** Adds or edits a link, message or licence pool. A message uses the same rich text editor as policies (bold, italic, links, lists; never HTML). */
function AssetDialog({ productId, kind, asset, onClose, onDone }: { productId: string; kind: "link" | "message" | "license"; asset?: DigitalAsset; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(asset?.name ?? "");
  const [url, setUrl] = useState(asset?.url ?? "");
  const [mode, setMode] = useState<"show" | "redirect">(asset?.linkMode ?? "show");
  const initial = useMemo<PolicyBlock[]>(() => (asset?.bodyRich?.blocks as PolicyBlock[] | undefined) ?? (asset?.body ? textToPolicyBlocks(asset.body) : []), [asset]);
  const [blocks, setBlocks] = useState<PolicyBlock[]>(initial);
  const [formError, setFormError] = useState<string | null>(null);
  const done = {
    onSuccess: () => {
      toast.success(asset ? "Saved" : "Added");
      onDone();
      onClose();
    },
    onError: (err: unknown) => toast.error(errorMessage(err)),
  };
  const create = useMutation(orpc.admin.digital.createAsset.mutationOptions(done));
  const update = useMutation(orpc.admin.digital.updateAsset.mutationOptions(done));
  const pending = create.isPending || update.isPending;
  const copy = ADD_COPY[kind];

  function submit() {
    setFormError(null);
    if (kind === "message" && blocks.length === 0) {
      setFormError("Write the message buyers should see.");
      return;
    }
    const rich = { v: 1 as const, blocks };
    if (asset) {
      update.mutate({ id: asset.id, name: name.trim(), ...(kind === "link" ? { url: url.trim(), linkMode: mode } : {}), ...(kind === "message" ? { bodyRich: rich } : {}) });
    } else {
      create.mutate({ productId, variantId: null, kind, name: name.trim(), ...(kind === "link" ? { url: url.trim(), linkMode: mode } : {}), ...(kind === "message" ? { bodyRich: rich } : {}) });
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={kind === "message" ? "max-w-2xl" : undefined}>
        <DialogHeader>
          <DialogTitle>{asset ? `Edit ${kind}` : copy.title}</DialogTitle>
          <DialogDescription>{copy.hint}</DialogDescription>
        </DialogHeader>
        <form
          id="digital-asset-form"
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-1.5">
            <label htmlFor="da-name" className="text-sm font-medium text-foreground">
              {kind === "link" ? "Button text the buyer sees" : "Title the buyer sees"}
            </label>
            <Input id="da-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "link" ? "Open the course folder" : undefined} />
          </div>
          {kind === "link" ? (
            <>
              <div className="grid gap-1.5">
                <label htmlFor="da-url" className="text-sm font-medium text-foreground">
                  Web address
                </label>
                <Input id="da-url" type="url" required placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
                <p className="text-xs text-muted-foreground">Anyone with the address can open it, so use an unlisted or private-share link (Google Drive, Dropbox, Notion, YouTube unlisted).</p>
              </div>
              <fieldset className="grid gap-2">
                <legend className="mb-1 text-sm font-medium text-foreground">What happens after payment</legend>
                {(
                  [
                    ["show", "Show it", "Listed on the order page, in the buyer's downloads and kept there."],
                    ["redirect", "Send the buyer there", "Shown as the main button on the order page, and the buyer is taken to it after a short countdown they can cancel. Only the first such link is used."],
                  ] as const
                ).map(([value, title, hint]) => (
                  <label key={value} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 has-[:checked]:border-primary/60 has-[:checked]:bg-primary/5">
                    <input type="radio" name="da-mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1" />
                    <span>
                      <span className="block text-sm font-medium text-foreground">{title}</span>
                      <span className="block text-xs text-muted-foreground">{hint}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            </>
          ) : null}
          {kind === "message" ? (
            <div className="grid gap-1.5">
              <span id="da-body-label" className="text-sm font-medium text-foreground">
                Message
              </span>
              <PolicyRichEditor initialBlocks={initial} resetKey={asset?.id ?? "new"} onChange={setBlocks} compact placeholder="Write what the buyer should see, for example how to get started. Select text to add a link." label="Message" />
              {formError ? <p className="text-xs text-destructive">{formError}</p> : null}
            </div>
          ) : null}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="digital-asset-form" disabled={pending}>
            {asset ? null : <Plus className="mr-1.5 h-4 w-4" aria-hidden />}
            {pending ? "Saving…" : asset ? "Save" : "Add"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A message that was written before formatting existed: its lines become paragraphs. */
function textToPolicyBlocks(text: string): PolicyBlock[] {
  return text
    .split(/\n{2,}|\n/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => ({ type: "paragraph" as const, text: t.slice(0, 2000) }));
}

function AddKeysDialog({ asset, onClose, onDone }: { asset: DigitalAsset; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const keys = text
    .split(/\r?\n/)
    .map((k) => k.trim())
    .filter(Boolean);
  const add = useMutation(
    orpc.admin.digital.addLicenseKeys.mutationOptions({
      onSuccess: (r) => {
        toast.success(`${r.added} added${r.duplicates ? `, ${r.duplicates} already in the pool` : ""}. ${r.available} available.`);
        onDone();
        onClose();
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add keys to {asset.name}</DialogTitle>
          <DialogDescription>One key per line, up to 5,000 at a time. Keys are stored encrypted. Duplicates are skipped.</DialogDescription>
        </DialogHeader>
        <label htmlFor="dk-keys" className="sr-only">
          Licence keys, one per line
        </label>
        <Textarea id="dk-keys" rows={8} className="font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={add.isPending || keys.length === 0} onClick={() => add.mutate({ assetId: asset.id, keys })}>
            {add.isPending ? "Adding…" : `Add ${keys.length} key${keys.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
