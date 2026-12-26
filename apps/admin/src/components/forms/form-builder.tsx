import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Building2, Briefcase, CheckSquare, ChevronDown, Heading, Mail, MapPin, Phone, Plus, ShieldCheck, SlidersHorizontal, TextCursorInput, Trash2, Type, User, AlignLeft, X } from "lucide-react";
import { Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Field, FieldDescription, FieldGroup, FieldLabel, Input, SimpleSelect, Switch, Textarea } from "@bs/ui";
import { MediaPickerDialog } from "@bs/content-admin/media/media-picker-dialog.tsx";
import { FORM_FIELD_DEFAULT_LABEL, type FormElement, type FormFieldKind, type SavedFormConfig } from "@bs/contracts";

type FieldEl = Extract<FormElement, { type: "field" }>;

interface PaletteItem {
  id: string;
  title: string;
  hint: string;
  icon: ReactNode;
  make: () => FormElement;
}

const newId = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
const field = (kind: FormFieldKind, extra: Partial<FieldEl> = {}): FieldEl => ({
  id: newId(kind),
  type: "field",
  kind,
  label: FORM_FIELD_DEFAULT_LABEL[kind],
  placeholder: "",
  required: false,
  width: "full",
  options: [],
  multiple: false,
  ...extra,
});

const ICON = "size-3.5 shrink-0 text-muted-foreground";
const PREMADE: PaletteItem[] = [
  { id: "first_name", title: "First name", hint: "Joins the name shown in your inbox", icon: <User className={ICON} aria-hidden />, make: () => field("first_name", { width: "half" }) },
  { id: "last_name", title: "Last name", hint: "Joins the name shown in your inbox", icon: <User className={ICON} aria-hidden />, make: () => field("last_name", { width: "half" }) },
  { id: "email", title: "Email address", hint: "Required, one per form", icon: <Mail className={ICON} aria-hidden />, make: () => field("email", { required: true }) },
  { id: "phone", title: "Phone number", hint: "Digits, spaces and +", icon: <Phone className={ICON} aria-hidden />, make: () => field("phone") },
  { id: "company", title: "Company name", hint: "Business or organisation", icon: <Building2 className={ICON} aria-hidden />, make: () => field("company") },
  { id: "job_title", title: "Job title", hint: "Role or position", icon: <Briefcase className={ICON} aria-hidden />, make: () => field("job_title") },
  { id: "address", title: "Address", hint: "A few lines of text", icon: <MapPin className={ICON} aria-hidden />, make: () => field("address") },
  { id: "consent", title: "Privacy and consent", hint: "A tick box visitors must accept", icon: <ShieldCheck className={ICON} aria-hidden />, make: () => field("consent", { required: true }) },
];
const TEXTS: PaletteItem[] = [
  { id: "heading", title: "Section heading", hint: "A prominent line of text", icon: <Heading className={ICON} aria-hidden />, make: () => ({ id: newId("heading"), type: "heading", text: "Section heading" }) },
  { id: "paragraph", title: "Text paragraph", hint: "Help text or a short note", icon: <AlignLeft className={ICON} aria-hidden />, make: () => ({ id: newId("text"), type: "paragraph", text: "Add your text here." }) },
];
const CUSTOM: PaletteItem[] = [
  { id: "short_text", title: "Short text", hint: "One line", icon: <TextCursorInput className={ICON} aria-hidden />, make: () => field("short_text") },
  { id: "long_text", title: "Paragraph text", hint: "Several lines, like a message", icon: <Type className={ICON} aria-hidden />, make: () => field("long_text") },
  { id: "dropdown", title: "Dropdown", hint: "Pick from a list of choices", icon: <ChevronDown className={ICON} aria-hidden />, make: () => field("dropdown", { options: ["Option 1", "Option 2"] }) },
  { id: "checkbox", title: "Checkbox", hint: "A single tick box", icon: <CheckSquare className={ICON} aria-hidden />, make: () => field("checkbox") },
];

const KIND_TITLE: Record<FormFieldKind, string> = {
  first_name: "First name",
  last_name: "Last name",
  email: "Email",
  phone: "Phone",
  company: "Company",
  job_title: "Job title",
  address: "Address",
  short_text: "Short text",
  long_text: "Paragraph",
  dropdown: "Dropdown",
  checkbox: "Checkbox",
  consent: "Consent",
};

/** A form problem shown inside the tab's own card, so it never pushes the layout. */
function Problem({ text }: { text?: string | null | undefined }) {
  return text ? <Alert variant="destructive" className="border border-destructive/40 py-2 text-xs">{text}</Alert> : null;
}

function Toggle({ id, label, hint, checked, onChange, disabled }: { id: string; label: string; hint?: string | undefined; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Field orientation="horizontal" className="justify-between">
      <div>
        <FieldLabel htmlFor={id} className="cursor-pointer text-sm font-normal">{label}</FieldLabel>
        {hint ? <p className="text-muted-foreground">{hint}</p> : null}
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={(c) => onChange(Boolean(c))} />
    </Field>
  );
}

function Palette({ title, items, onAdd, hasEmail }: { title: string; items: PaletteItem[]; onAdd: (el: FormElement) => void; hasEmail: boolean }) {
  return (
    <div className="grid gap-1.5">
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
      <div className="grid gap-1.5 xl:grid-cols-2">
      {items.map((it) => {
        const blocked = it.id === "email" && hasEmail;
        return (
          <button
            key={it.id}
            type="button"
            disabled={blocked}
            onClick={() => onAdd(it.make())}
            title={blocked ? "Already on the form" : it.hint}
            className="flex items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5 text-left transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            {it.icon}
            <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">{it.title}</span>
            <Plus className="size-3 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        );
      })}
      </div>
    </div>
  );
}

function ElementSettings({ el, onChange }: { el: FormElement; onChange: (next: FormElement) => void }) {
  if (el.type !== "field") {
    return (
      <Field>
        <FieldLabel htmlFor={`${el.id}-text`}>{el.type === "heading" ? "Heading text" : "Paragraph text"}</FieldLabel>
        {el.type === "heading" ? (
          <Input id={`${el.id}-text`} value={el.text} maxLength={200} onChange={(e) => onChange({ ...el, text: e.target.value })} />
        ) : (
          <Textarea id={`${el.id}-text`} value={el.text} maxLength={800} rows={3} onChange={(e) => onChange({ ...el, text: e.target.value })} />
        )}
      </Field>
    );
  }
  const isEmail = el.kind === "email";
  const tick = el.kind === "checkbox" || el.kind === "consent";
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor={`${el.id}-label`}>{tick ? "Text next to the box" : "Label"}</FieldLabel>
        <Input id={`${el.id}-label`} value={el.label} maxLength={80} onChange={(e) => onChange({ ...el, label: e.target.value })} />
        {el.kind === "consent" ? <FieldDescription>Say what visitors agree to, for example a link-free sentence about your privacy policy.</FieldDescription> : null}
      </Field>
      {tick ? null : (
        <Field>
          <FieldLabel htmlFor={`${el.id}-ph`}>Placeholder</FieldLabel>
          <Input id={`${el.id}-ph`} value={el.placeholder} maxLength={80} onChange={(e) => onChange({ ...el, placeholder: e.target.value })} />
        </Field>
      )}
      {el.kind === "dropdown" ? (
        <>
          <Field>
            <FieldLabel htmlFor={`${el.id}-opts`}>Choices</FieldLabel>
            <Input id={`${el.id}-opts`} defaultValue={el.options.join(", ")} placeholder="Sales, Support, Other" onChange={(e) => onChange({ ...el, options: e.target.value.split(",").map((o) => o.trim()).filter(Boolean) })} />
            <FieldDescription>Separate choices with commas.</FieldDescription>
          </Field>
          <Toggle id={`${el.id}-multi`} label="Visitors can pick several" checked={el.multiple} onChange={(v) => onChange({ ...el, multiple: v })} />
        </>
      ) : null}
      {tick ? null : (
        <Field>
          <FieldLabel htmlFor={`${el.id}-width`}>Width on desktop and tablet</FieldLabel>
          <SimpleSelect id={`${el.id}-width`} value={el.width} onChange={(v) => onChange({ ...el, width: v as "full" | "half" })} options={[{ value: "full", label: "Full row (100%)" }, { value: "half", label: "Half row (50%), sits beside another half" }]} />
          <FieldDescription>On phones every field is full width.</FieldDescription>
        </Field>
      )}
      <Toggle id={`${el.id}-req`} label="Required" hint={isEmail ? "The email field is always required." : undefined} checked={isEmail ? true : el.required} disabled={isEmail} onChange={(v) => onChange({ ...el, required: v })} />
    </FieldGroup>
  );
}

/** Tab 1: add elements from the left, arrange and set them up on the canvas. */
export function FieldsTab({ cfg, onChange, problem }: { cfg: SavedFormConfig; onChange: (next: SavedFormConfig) => void; problem?: string | null | undefined }) {
  const [open, setOpen] = useState<string | null>(null);
  const els = cfg.elements;
  const hasEmail = els.some((e) => e.type === "field" && e.kind === "email");
  const set = (next: FormElement[]) => onChange({ ...cfg, elements: next });
  const add = (el: FormElement) => {
    set([...els, el]);
    setOpen(el.id);
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= els.length) return;
    const next = [...els];
    [next[i], next[j]] = [next[j] as FormElement, next[i] as FormElement];
    set(next);
  };
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Form elements</CardTitle>
          <CardDescription>Click an element to add it to the form.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Palette title="Pre-made fields" items={PREMADE} onAdd={add} hasEmail={hasEmail} />
          <Palette title="Text and headings" items={TEXTS} onAdd={add} hasEmail={hasEmail} />
          <Palette title="Custom fields" items={CUSTOM} onAdd={add} hasEmail={hasEmail} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Your form ({els.length} {els.length === 1 ? "element" : "elements"})</CardTitle>
          <CardDescription>Use the arrows to reorder. Open the settings of an element to change its label, width and rules.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          <Problem text={problem} />
          {els.map((el, i) => {
            const isOpen = open === el.id;
            const required = el.type === "field" && (el.kind === "email" || el.required);
            const title = el.type === "field" ? el.label || FORM_FIELD_DEFAULT_LABEL[el.kind] : el.text || (el.type === "heading" ? "Heading" : "Paragraph");
            return (
              <div key={el.id} className="rounded-lg border border-border bg-card">
                <div className="flex items-center gap-1 px-2.5 py-1">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-foreground">{title}</span>
                    <Badge variant="secondary">{el.type === "field" ? KIND_TITLE[el.kind] : el.type === "heading" ? "Heading" : "Text"}</Badge>
                    {required ? <Badge>Required</Badge> : null}
                    {el.type === "field" && el.width === "half" ? <Badge variant="outline">Half</Badge> : null}
                  </div>
                  <Button type="button" variant="ghost" size="icon-sm" className="size-6 [&_svg]:size-3" aria-label={`Move ${title} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp />
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" className="size-6 [&_svg]:size-3" aria-label={`Move ${title} down`} disabled={i === els.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown />
                  </Button>
                  <Button type="button" variant={isOpen ? "secondary" : "ghost"} size="icon-sm" className="size-6 [&_svg]:size-3" aria-label={`Settings for ${title}`} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : el.id)}>
                    <SlidersHorizontal />
                  </Button>
                  {el.type === "field" && el.kind === "email" ? null : (
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${title}`} className="size-6 text-destructive hover:text-destructive [&_svg]:size-3" onClick={() => set(els.filter((x) => x.id !== el.id))}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
                {isOpen ? (
                  <div className="border-t border-border p-3">
                    <ElementSettings el={el} onChange={(next) => set(els.map((x) => (x.id === el.id ? next : x)))} />
                  </div>
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}

const OUTCOMES = [
  { id: "message", title: "Show a thank-you message", hint: "A confirmation appears inside the form." },
  { id: "download", title: "Give a free download", hint: "A download button appears after sending. Ideal for guides and price lists." },
  { id: "redirect", title: "Go to another page", hint: "Send visitors to a page of yours or any https address." },
] as const;

/** Tab 2: what visitors see or get after sending. */
export function ResponseTab({ cfg, onChange, problem }: { cfg: SavedFormConfig; onChange: (next: SavedFormConfig) => void; problem?: string | null | undefined }) {
  const [picker, setPicker] = useState(false);
  const r = cfg.response;
  const set = (p: Partial<SavedFormConfig["response"]>) => onChange({ ...cfg, response: { ...r, ...p } });
  const setDownload = (p: Partial<SavedFormConfig["response"]["download"]>) => set({ download: { ...r.download, ...p } });
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">After sending</CardTitle>
          <CardDescription>Choose what visitors see or receive straight after they send the form.</CardDescription>
        </CardHeader>
        <CardContent>
          <div role="radiogroup" aria-label="After sending" className="grid gap-2">
            {OUTCOMES.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={r.type === o.id}
                onClick={() => set({ type: o.id })}
                className="grid gap-0.5 rounded-lg border border-border bg-card px-3 py-2.5 text-left transition-colors hover:bg-muted aria-checked:border-foreground aria-checked:bg-muted"
              >
                <span className="text-sm font-medium text-foreground">{o.title}</span>
                <span className="text-xs text-muted-foreground">{o.hint}</span>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{r.type === "download" ? "Free download" : r.type === "redirect" ? "Go to another page" : "Thank-you message"}</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Problem text={problem} />
            <Field>
              <FieldLabel htmlFor="rs-message">{r.type === "download" ? "Message above the download button" : "Thank-you message"}</FieldLabel>
              <Textarea id="rs-message" value={r.message} maxLength={300} rows={3} onChange={(e) => set({ message: e.target.value })} />
              {r.type === "redirect" ? <FieldDescription>Only shown if the visitor cannot be sent on.</FieldDescription> : null}
            </Field>

            {r.type === "download" ? (
              <>
                <Field>
                  <FieldLabel>File from your media library</FieldLabel>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setPicker(true)}>
                      {r.download.mediaId ? "Change file" : "Choose a file"}
                    </Button>
                    {r.download.mediaId ? (
                      <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setDownload({ mediaId: null })}>
                        Remove
                      </Button>
                    ) : null}
                    <span className="text-muted-foreground">{r.download.mediaId ? "A file is attached." : "No file chosen."}</span>
                  </div>
                </Field>
                <Field>
                  <FieldLabel htmlFor="rs-url">Or a link to a file hosted elsewhere</FieldLabel>
                  <Input id="rs-url" value={r.download.url} placeholder="https://example.com/guide.pdf" disabled={Boolean(r.download.mediaId)} onChange={(e) => setDownload({ url: e.target.value })} />
                  <FieldDescription>Anyone who has the link can open the file, so use it for material you are happy to share.</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="rs-dl-label">Download button text</FieldLabel>
                  <Input id="rs-dl-label" value={r.download.buttonLabel} maxLength={60} onChange={(e) => setDownload({ buttonLabel: e.target.value })} />
                </Field>
              </>
            ) : null}

            {r.type === "redirect" ? (
              <Field>
                <FieldLabel htmlFor="rs-redirect">Send visitors to</FieldLabel>
                <Input id="rs-redirect" value={r.redirectUrl} placeholder="/thank-you or https://example.com/thanks" onChange={(e) => set({ redirectUrl: e.target.value })} />
                <FieldDescription>A page on your store like /thank-you, or a full https:// address.</FieldDescription>
              </Field>
            ) : null}

            <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">What visitors see</p>
              {r.type === "redirect" ? (
                <p className="text-foreground">They go straight to <span className="font-mono">{r.redirectUrl || "(address not set)"}</span>.</p>
              ) : (
                <div className="grid justify-items-start gap-2">
                  <p className="text-foreground">{r.message || "Thank you!"}</p>
                  {r.type === "download" ? <span className="rounded-md bg-foreground px-3 py-1.5 text-background">{r.download.buttonLabel || "Download"}</span> : null}
                </div>
              )}
            </div>
          </FieldGroup>
        </CardContent>
      </Card>

      <MediaPickerDialog
        open={picker}
        onOpenChange={setPicker}
        accept={["document", "image", "video"]}
        multiple={false}
        onSelect={(selected) => {
          if (selected[0]) setDownload({ mediaId: selected[0].id, url: "" });
        }}
        title="Choose the download"
      />
    </div>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Extra addresses as pills: type one, press Enter, comma or Add. Saved with the form. */
function RecipientPills({ emails, onChange }: { emails: string[]; onChange: (next: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const add = () => {
    const parts = draft.split(/[,\s;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
    if (parts.length === 0) return;
    const bad = parts.find((e) => !EMAIL.test(e));
    if (bad) {
      setError(`"${bad}" is not a valid email address.`);
      return;
    }
    const next = [...new Set([...emails, ...parts])];
    if (next.length > 10) {
      setError("You can add up to 10 addresses.");
      return;
    }
    onChange(next);
    setDraft("");
    setError("");
  };
  return (
    <Field>
      <FieldLabel htmlFor="nt-recipient">Also email submissions to</FieldLabel>
      <div className="flex gap-2">
        <Input
          id="nt-recipient"
          type="email"
          value={draft}
          maxLength={254}
          placeholder="sales@yourstore.com"
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            setError("");
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" variant="outline" onClick={add} disabled={!draft.trim()}>
          Add
        </Button>
      </div>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      {emails.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Extra recipients">
          {emails.map((e) => (
            <li key={e} className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-2 py-1 text-xs text-foreground">
              {e}
              <button type="button" aria-label={`Remove ${e}`} className="rounded text-muted-foreground hover:text-foreground" onClick={() => onChange(emails.filter((x) => x !== e))}>
                <X className="size-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <FieldDescription>Optional. These addresses get every submission of this form, on top of you and your admins. More addresses for every form: Settings, Staff alerts. Press Save form to keep your changes.</FieldDescription>
    </Field>
  );
}

/** Tab 4: who is told, and whether the visitor joins the newsletter. */
export function NotifyTab({ cfg, onChange, problem }: { cfg: SavedFormConfig; onChange: (next: SavedFormConfig) => void; problem?: string | null | undefined }) {
  // The single address of earlier saves joins the list so it shows as a pill too.
  const emails = [...new Set([...cfg.recipientEmails, ...(cfg.recipientEmail ? [cfg.recipientEmail.toLowerCase()] : [])])];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Notifications and newsletter</CardTitle>
        <CardDescription>Every submission lands in Form submissions and alerts you and your admins.</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Problem text={problem} />
          <RecipientPills emails={emails} onChange={(next) => onChange({ ...cfg, recipientEmails: next, recipientEmail: "" })} />
          <Toggle id="nt-subscribe" label="Subscribe visitors to your newsletter" hint="Adds the email with a consent record. Say so in the small print under the button." checked={cfg.subscribe} onChange={(v) => onChange({ ...cfg, subscribe: v })} />
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
