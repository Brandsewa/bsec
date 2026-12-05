import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { TaxClassItem } from "@bs/contracts";
import { Badge, Button, ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, SimpleSelect, toast } from "@bs/ui";
import { SettingsCard } from "./settings-page.tsx";
import { orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { INDIA_CLASSES, INDIA_SOURCE_URL, SUGGESTED_AS_OF } from "@bs/contracts/tax-suggestions";

/** Common India GST rates since 22 September 2025. Shortcuts only: any rate from 0 to 100 can be typed. */
const GST_PRESETS = ["0", "3", "5", "18", "40"];

const percent = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;

interface Draft {
  /** null while adding a new class. */
  id: string | null;
  name: string;
  rate: string;
  hsn: string;
}

export function TaxClassesCard({ classes, india }: { classes: TaxClassItem[]; india: boolean }) {
  const queryClient = useQueryClient();
  const create = useMutation(orpc.admin.taxClasses.create.mutationOptions());
  const update = useMutation(orpc.admin.taxClasses.update.mutationOptions());
  const remove = useMutation(orpc.admin.taxClasses.delete.mutationOptions());

  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<TaxClassItem | null>(null);
  const [replacementId, setReplacementId] = useState("");

  const [suggesting, setSuggesting] = useState(false);
  const missing = INDIA_CLASSES.filter((s) => !classes.some((c) => c.rateBps === s.rateBps || c.name === s.name));

  async function addSuggested() {
    try {
      for (const s of missing) await create.mutateAsync({ name: s.name, rateBps: s.rateBps, isDefault: false, suggestedAsOf: SUGGESTED_AS_OF });
      done("Suggested classes added");
    } catch (err) {
      failed(err);
    }
    setSuggesting(false);
  }

  const others = classes.filter((c) => c.id !== deleting?.id);

  function done(message: string) {
    toast.success(message);
    setDraft(null);
    setDeleting(null);
    void queryClient.invalidateQueries({ queryKey: orpc.admin.taxSettings.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.taxClasses.key() });
  }
  const failed = (err: unknown) => toast.error(errorMessage(err));

  function save(e: FormEvent) {
    e.preventDefault();
    if (!draft || !draft.name.trim()) return;
    const values = { name: draft.name.trim(), rateBps: Math.round(Number(draft.rate) * 100) };
    const defaultHsn = draft.hsn.trim() || null;
    if (draft.id) {
      update.mutate({ id: draft.id, ...values, defaultHsn }, { onSuccess: () => done("Tax class saved"), onError: failed });
    } else {
      create.mutate({ ...values, defaultHsn, isDefault: false }, { onSuccess: () => done("Tax class created"), onError: failed });
    }
  }

  function askDelete(cls: TaxClassItem) {
    setReplacementId(classes.find((c) => c.isDefault)?.id ?? "");
    setDeleting(cls);
  }

  const saving = create.isPending || update.isPending;

  return (
    <SettingsCard
      title="Tax classes"
      description={india ? "GST rates assigned to catalogue products" : "Group products that are taxed differently, then set their rates under Tax regions."}
      actions={
        <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setDraft({ id: null, name: "", rate: india ? "18" : "0", hsn: "" })}>
          <Plus className="h-4 w-4" />
          Add tax class
        </Button>
      }
    >
      {india && missing.length > 0 ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setSuggesting(true)}>
          Load suggested rates
        </Button>
      ) : null}
      <ul className="divide-y divide-border rounded-lg border border-border text-xs">
        {classes.map((cls) => (
          <li key={cls.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-foreground">{cls.name}</span>
                {cls.isDefault ? <Badge variant="secondary">Default</Badge> : null}
              </div>
              <div className="mt-0.5 text-muted-foreground">
                {india ? `Rate: ${percent(cls.rateBps)}` : "Rates are set per region"}
                {cls.defaultHsn ? ` · Default ${india ? "HSN" : "HS"} code: ${cls.defaultHsn}` : ""}
              </div>
            </div>
            <div className="flex items-center gap-1">
              {!cls.isDefault ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ id: cls.id, isDefault: true }, { onSuccess: () => done(`${cls.name} is now the default`), onError: failed })}
                >
                  Make default
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground"
                aria-label={`Edit ${cls.name}`}
                onClick={() => setDraft({ id: cls.id, name: cls.name, rate: String(cls.rateBps / 100), hsn: cls.defaultHsn ?? "" })}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              {!cls.isDefault ? (
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" aria-label={`Delete ${cls.name}`} onClick={() => askDelete(cls)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      <Dialog open={draft !== null} onOpenChange={(open) => (open ? undefined : setDraft(null))}>
        <DialogContent className="sm:max-w-md">
          {draft ? (
            <form onSubmit={save} className="grid gap-4">
              <DialogHeader>
                <DialogTitle>{draft.id ? "Edit tax class" : "New tax class"}</DialogTitle>
                <DialogDescription>A changed rate applies to new orders. Orders already placed keep their tax.</DialogDescription>
              </DialogHeader>
              <Field id="taxClassName" label="Class name">
                <Input id="taxClassName" required maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Essential foods" />
              </Field>
              {india ? (
                <Field id="taxClassRate" label="Tax rate (%)">
                  <Input id="taxClassRate" type="number" inputMode="decimal" required min={0} max={100} step={0.01} value={draft.rate} onChange={(e) => setDraft({ ...draft, rate: e.target.value })} />
                </Field>
              ) : null}
              {india ? (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Common GST rates">
                  {GST_PRESETS.map((rate) => (
                    <Button key={rate} type="button" size="sm" variant="outline" onClick={() => setDraft({ ...draft, rate })}>
                      {rate}%
                    </Button>
                  ))}
                </div>
              ) : null}
              <Field id="taxClassHsn" label={india ? "Default HSN code (optional)" : "Default HS code (optional)"}>
                <Input id="taxClassHsn" inputMode="numeric" maxLength={8} pattern="[0-9]{4}([0-9]{2}([0-9]{2})?)?" title="4, 6 or 8 digits" value={draft.hsn} onChange={(e) => setDraft({ ...draft, hsn: e.target.value })} placeholder="e.g. 1006" />
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDraft(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving…" : draft.id ? "Save class" : "Create class"}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => (open ? undefined : setDeleting(null))}
        title={`Delete ${deleting?.name ?? "tax class"}?`}
        description="Products that use this class move to the class you choose below. Region rates set only for this class are removed."
        confirmLabel="Delete class"
        cancelLabel="Cancel"
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate({ id: deleting.id, ...(replacementId ? { replacementId } : {}) }, { onSuccess: () => done("Tax class removed"), onError: failed });
        }}
      >
        <Field id="taxClassReplacement" label="Move products to">
          <SimpleSelect id="taxClassReplacement" value={replacementId} onChange={setReplacementId} options={others.map((c) => ({ value: c.id, label: india ? `${c.name} (${percent(c.rateBps)})` : c.name }))} />
        </Field>
      </ConfirmDialog>

      <ConfirmDialog
        open={suggesting}
        onOpenChange={setSuggesting}
        title="Add suggested GST classes?"
        description={`These are suggestions as of ${SUGGESTED_AS_OF}: ${missing.map((s) => s.name).join(", ")}. They may be wrong or out of date and do not say which rate a product takes. You are responsible for the rate you apply.`}
        confirmLabel="I understand, add them"
        cancelLabel="Cancel"
        pending={create.isPending}
        onConfirm={() => void addSuggested()}
      >
        <a className="text-sm underline" href={INDIA_SOURCE_URL} target="_blank" rel="noreferrer">
          Check the rates with CBIC
        </a>
      </ConfirmDialog>
    </SettingsCard>
  );
}
