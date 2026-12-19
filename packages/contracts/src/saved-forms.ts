import { oc } from "@orpc/contract";
import { z } from "zod";

/**
 * Saved forms (docs/FORMS-LIBRARY-PLAN.md). A form is created once under Admin > Forms and picked in the theme builder.
 * v1 has a fixed set of fields (email always, the rest switchable); custom fields extend `config` later, so `version` is stored.
 */
export const SAVED_FORM_KINDS = ["contact", "subscribe", "lead"] as const;
export type SavedFormKind = (typeof SAVED_FORM_KINDS)[number];

const label = (fallback: string) => z.string().trim().max(60).default(fallback);

// ---- Version 1: the fixed field set the library started with. Read only: old stored forms are converted on read. ----------
const toggle = (show: boolean, required: boolean, text: string) =>
  z.object({ show: z.boolean().default(show), required: z.boolean().default(required), label: label(text) });
const V1Name = toggle(true, true, "Name");
const V1Phone = toggle(false, false, "Phone number");
const V1Message = toggle(true, true, "Message");
const V1Dropdown = z.object({
  show: z.boolean().default(false),
  label: label("Topic"),
  multiple: z.boolean().default(false),
  options: z.array(z.string()).max(20).default([]),
});
const SavedFormConfigV1 = z.object({
  version: z.literal(1),
  fields: z.object({
    name: V1Name.default(() => V1Name.parse({})),
    emailLabel: label("Email"),
    phone: V1Phone.default(() => V1Phone.parse({})),
    dropdown: V1Dropdown.default(() => V1Dropdown.parse({})),
    message: V1Message.default(() => V1Message.parse({})),
  }),
  submitLabel: z.string().default("Send message"),
  successMessage: z.string().default("Thank you! We have received your message."),
  consentText: z.string().default(""),
  recipientEmail: z.string().default(""),
  subscribe: z.boolean().default(false),
  download: z.object({ mediaId: z.string().uuid().nullable().default(null), buttonLabel: label("Download") }).default({ mediaId: null, buttonLabel: "Download" }),
});

// ---- Version 2: a list of elements the merchant arranges, plus response, style and notification settings. ---------------
export const FORM_FIELD_KINDS = ["first_name", "last_name", "email", "phone", "company", "job_title", "address", "short_text", "long_text", "dropdown", "checkbox", "consent"] as const;
export type FormFieldKind = (typeof FORM_FIELD_KINDS)[number];
const ElementId = z.string().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/);

export const FormFieldElement = z.object({
  id: ElementId,
  type: z.literal("field"),
  kind: z.enum(FORM_FIELD_KINDS),
  label: z.string().trim().max(80).default(""),
  placeholder: z.string().trim().max(80).default(""),
  required: z.boolean().default(false),
  width: z.enum(["full", "half"]).default("full"),
  /** Dropdown choices. */
  options: z.array(z.string().trim().min(1).max(60).refine((v) => !v.includes(","), "A choice cannot contain a comma")).max(30).default([]),
  /** Dropdown: a visitor may pick several choices. */
  multiple: z.boolean().default(false),
});
export const FormHeadingElement = z.object({ id: ElementId, type: z.literal("heading"), text: z.string().trim().max(200).default("") });
export const FormParagraphElement = z.object({ id: ElementId, type: z.literal("paragraph"), text: z.string().trim().max(800).default("") });
export const FormElement = z.discriminatedUnion("type", [FormFieldElement, FormHeadingElement, FormParagraphElement]);
export type FormElement = z.infer<typeof FormElement>;
export type FormFieldElement = z.infer<typeof FormFieldElement>;

/** What an empty label shows; the builder and the storefront use the same words. */
export const FORM_FIELD_DEFAULT_LABEL: Record<FormFieldKind, string> = {
  first_name: "First name",
  last_name: "Last name",
  email: "Email",
  phone: "Phone number",
  company: "Company",
  job_title: "Job title",
  address: "Address",
  short_text: "Short answer",
  long_text: "Message",
  dropdown: "Choose one",
  checkbox: "I agree",
  consent: "I agree to be contacted and accept the privacy policy",
};

const Hex = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).or(z.literal(""));
/** Empty colours follow the store's theme. */
export const FormStyleSchema = z.object({
  accent: Hex.default(""),
  containerBg: Hex.default(""),
  padding: z.enum(["none", "sm", "md", "lg"]).default("none"),
  radius: z.enum(["square", "sm", "md", "lg"]).default("md"),
  outerBorder: z.boolean().default(false),
  fieldBg: Hex.default(""),
  inputText: Hex.default(""),
  placeholderColor: Hex.default(""),
  labelColor: Hex.default(""),
  checkboxAccent: Hex.default(""),
  fieldBorder: Hex.default(""),
  borderSize: z.enum(["none", "thin", "medium", "thick"]).default("thin"),
  inputSize: z.enum(["sm", "md", "lg"]).default("sm"),
  labelSize: z.enum(["sm", "md", "lg"]).default("sm"),
  buttonSize: z.enum(["sm", "md", "lg"]).default("md"),
  /** The submit button: its own width and where it sits in the row. */
  buttonWidth: z.enum(["auto", "full"]).default("auto"),
  buttonAlign: z.enum(["left", "center", "right"]).default("left"),
});
export type FormStyle = z.infer<typeof FormStyleSchema>;

const SafeUrl = z.string().trim().max(500).refine((u) => u === "" || /^https:\/\/[^\s]+$/i.test(u) || /^\/(?!\/)[^\s]*$/.test(u), "Use a full https:// address or a path like /thank-you");
const DownloadSchema = z.object({
  mediaId: z.string().uuid().nullable().default(null),
  /** A file hosted elsewhere (https only), used when no library file is chosen. */
  url: z.string().trim().max(500).refine((u) => u === "" || /^https:\/\/[^\s]+$/i.test(u), "Use a full https:// address").default(""),
  buttonLabel: label("Download"),
});
export const FormResponseSchema = z.object({
  type: z.enum(["message", "download", "redirect"]).default("message"),
  message: z.string().trim().max(300).default("Thank you! We have received your message."),
  download: DownloadSchema.default(() => DownloadSchema.parse({})),
  redirectUrl: SafeUrl.default(""),
});
export type FormResponse = z.infer<typeof FormResponseSchema>;

export const SavedFormConfigSchema = z
  .object({
    version: z.literal(2).default(2),
    elements: z.array(FormElement).min(1).max(40),
    submitLabel: z.string().trim().max(40).default("Send message"),
    /** Small print under the button. */
    consentText: z.string().trim().max(200).default(""),
    response: FormResponseSchema.default(() => FormResponseSchema.parse({})),
    style: FormStyleSchema.default(() => FormStyleSchema.parse({})),
    /** One more address that gets each submission (owner and admins always do). Saved here, never taken from the visitor. */
    recipientEmail: z.string().trim().max(254).email().or(z.literal("")).default(""),
    /** More addresses that get each submission, saved here. Replaces the single `recipientEmail` of earlier saves (still read). */
    recipientEmails: z.array(z.string().trim().toLowerCase().max(254).email()).max(10).default([]),
    /** Also subscribe the email to the newsletter (with a consent record). */
    subscribe: z.boolean().default(false),
  })
  .superRefine((c, ctx) => {
    const ids = new Set<string>();
    for (const [i, e] of c.elements.entries()) {
      if (ids.has(e.id)) ctx.addIssue({ code: "custom", message: "Every element needs its own id", path: ["elements", i, "id"] });
      ids.add(e.id);
      if (e.type === "field" && e.kind === "dropdown" && e.options.length === 0) ctx.addIssue({ code: "custom", message: "Add at least one choice to the dropdown", path: ["elements", i, "options"] });
    }
    const emails = c.elements.filter((e) => e.type === "field" && e.kind === "email");
    if (emails.length !== 1) ctx.addIssue({ code: "custom", message: "A form needs exactly one email field", path: ["elements"] });
    if (c.response.type === "download" && !c.response.download.mediaId && !c.response.download.url) ctx.addIssue({ code: "custom", message: "Choose a file or enter a download link", path: ["response", "download"] });
    if (c.response.type === "redirect" && !c.response.redirectUrl) ctx.addIssue({ code: "custom", message: "Enter the address to send visitors to", path: ["response", "redirectUrl"] });
  });
export type SavedFormConfig = z.infer<typeof SavedFormConfigSchema>;

/** Every extra address of a form: the list plus the single address of earlier saves, lower case, no duplicates. */
export function formRecipients(c: Pick<SavedFormConfig, "recipientEmail" | "recipientEmails">): string[] {
  return [...new Set([...c.recipientEmails, ...(c.recipientEmail ? [c.recipientEmail.toLowerCase()] : [])])];
}

const field = (id: string, kind: FormFieldKind, label: string, extra: Partial<FormFieldElement> = {}): FormFieldElement =>
  FormFieldElement.parse({ id, type: "field", kind, label, ...extra });

/** Starting settings per kind; every one can be changed afterwards. */
export function defaultSavedFormConfig(kind: SavedFormKind): SavedFormConfig {
  if (kind === "subscribe") {
    return SavedFormConfigSchema.parse({
      elements: [field("email", "email", "Email", { required: true, placeholder: "Your email address" })],
      submitLabel: "Subscribe",
      consentText: "You can unsubscribe at any time.",
      response: { message: "Thank you for subscribing!" },
      subscribe: true,
    });
  }
  if (kind === "lead") {
    return SavedFormConfigSchema.parse({
      elements: [field("first_name", "first_name", "First name", { required: true, width: "half" }), field("last_name", "last_name", "Last name", { width: "half" }), field("email", "email", "Email", { required: true }), field("phone", "phone", "Phone number")],
      submitLabel: "Get it now",
      response: { type: "message", message: "Thank you! We will be in touch." },
    });
  }
  return SavedFormConfigSchema.parse({
    elements: [
      field("first_name", "first_name", "First name", { required: true, width: "half" }),
      field("last_name", "last_name", "Last name", { width: "half" }),
      field("email", "email", "Email", { required: true }),
      field("phone", "phone", "Phone number"),
      field("message", "long_text", "Message", { required: true }),
    ],
  });
}

/**
 * Reads a stored config of any version as version 2. A version 1 form (the fixed field set) is converted element by element;
 * anything unreadable returns null so the caller can fall back to the kind's defaults.
 */
export function normalizeSavedFormConfig(raw: unknown): SavedFormConfig | null {
  const v2 = SavedFormConfigSchema.safeParse(raw);
  if (v2.success) return v2.data;
  const v1 = SavedFormConfigV1.safeParse(raw);
  if (!v1.success) return null;
  const c = v1.data;
  const f = c.fields;
  const elements: unknown[] = [];
  if (f.name.show) elements.push({ id: "name", type: "field", kind: "first_name", label: f.name.label, required: f.name.required, placeholder: "" });
  elements.push({ id: "email", type: "field", kind: "email", label: f.emailLabel, required: true });
  if (f.phone.show) elements.push({ id: "phone", type: "field", kind: "phone", label: f.phone.label, required: f.phone.required });
  if (f.dropdown.show && f.dropdown.options.length > 0) elements.push({ id: "dropdown", type: "field", kind: "dropdown", label: f.dropdown.label, required: true, multiple: f.dropdown.multiple, options: f.dropdown.options });
  if (f.message.show) elements.push({ id: "message", type: "field", kind: "long_text", label: f.message.label, required: f.message.required });
  const download = c.download.mediaId !== null;
  const out = SavedFormConfigSchema.safeParse({
    elements,
    submitLabel: c.submitLabel,
    consentText: c.consentText,
    response: { type: download ? "download" : "message", message: c.successMessage, download: { mediaId: c.download.mediaId, buttonLabel: c.download.buttonLabel } },
    recipientEmail: c.recipientEmail,
    subscribe: c.subscribe,
  });
  return out.success ? out.data : null;
}

export const SavedFormHandle = z.string().trim().min(1).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes");

export const SavedFormSummary = z.object({
  id: z.string().uuid(),
  handle: z.string(),
  name: z.string(),
  kind: z.enum(SAVED_FORM_KINDS),
  status: z.enum(["active", "off", "archived"]),
  /** The short ID shown in lists, like FRM-3F9A2C. */
  reference: z.string(),
  submissions: z.number().int(),
  updatedAt: z.string(),
});

export const SavedFormDetail = SavedFormSummary.omit({ submissions: true }).extend({ config: SavedFormConfigSchema });
export type SavedFormDetail = z.infer<typeof SavedFormDetail>;

export const adminSavedFormsContract = {
  list: oc
    .route({ method: "GET", path: "/admin/saved-forms" })
    .output(z.array(SavedFormSummary)),
  get: oc
    .route({ method: "GET", path: "/admin/saved-forms/{id}" })
    .input(z.object({ id: z.string().uuid() }))
    .output(SavedFormDetail),
  create: oc
    .route({ method: "POST", path: "/admin/saved-forms" })
    .input(z.object({ name: z.string().trim().min(1).max(80), kind: z.enum(SAVED_FORM_KINDS), handle: SavedFormHandle.optional() }))
    .output(z.object({ id: z.string().uuid(), handle: z.string() })),
  update: oc
    .route({ method: "PATCH", path: "/admin/saved-forms/{id}" })
    .input(
      z.object({
        id: z.string().uuid(),
        name: z.string().trim().min(1).max(80).optional(),
        handle: SavedFormHandle.optional(),
        status: z.enum(["active", "off"]).optional(),
        config: SavedFormConfigSchema.optional(),
      }),
    )
    .output(z.object({ success: z.boolean() })),
  duplicate: oc
    .route({ method: "POST", path: "/admin/saved-forms/{id}/duplicate" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ id: z.string().uuid(), handle: z.string() })),
  /** Archive forms (they stop showing and receiving) or bring them back, switched off. */
  setArchived: oc
    .route({ method: "POST", path: "/admin/saved-forms/set-archived" })
    .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(100), archived: z.boolean() }))
    .output(z.object({ count: z.number().int() })),
  /** Delete archived forms for good. Their submissions are kept. */
  delete: oc
    .route({ method: "POST", path: "/admin/saved-forms/delete" })
    .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }))
    .output(z.object({ count: z.number().int() })),
};
