import { oc } from "@orpc/contract";
import { z } from "zod";

/**
 * Saved forms (docs/FORMS-LIBRARY-PLAN.md). A form is created once under Admin > Forms and picked in the theme builder.
 * v1 has a fixed set of fields (email always, the rest switchable); custom fields extend `config` later, so `version` is stored.
 */
export const SAVED_FORM_KINDS = ["contact", "subscribe", "lead"] as const;
export type SavedFormKind = (typeof SAVED_FORM_KINDS)[number];

const label = (fallback: string) => z.string().trim().max(60).default(fallback);

const toggle = (show: boolean, required: boolean, text: string) =>
  z.object({ show: z.boolean().default(show), required: z.boolean().default(required), label: label(text) });
const NameField = toggle(true, true, "Name");
const PhoneField = toggle(false, false, "Phone number");
const MessageField = toggle(true, true, "Message");
const DropdownField = z.object({
  show: z.boolean().default(false),
  label: label("Topic"),
  multiple: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(60).refine((s) => !s.includes(","), "A choice cannot contain a comma")).max(20).default([]),
});
const FieldsSchema = z.object({
  name: NameField.default(() => NameField.parse({})),
  emailLabel: label("Email"),
  phone: PhoneField.default(() => PhoneField.parse({})),
  dropdown: DropdownField.default(() => DropdownField.parse({})),
  message: MessageField.default(() => MessageField.parse({})),
});
const DownloadSchema = z.object({ mediaId: z.string().uuid().nullable().default(null), buttonLabel: label("Download") });

export const SavedFormConfigSchema = z.object({
  version: z.literal(1).default(1),
  fields: FieldsSchema.default(() => FieldsSchema.parse({})),
  submitLabel: z.string().trim().max(40).default("Send message"),
  successMessage: z.string().trim().max(200).default("Thank you! We have received your message."),
  consentText: z.string().trim().max(200).default(""),
  /** One more address that gets each submission (owner and admins always do). Saved here, never taken from the visitor. */
  recipientEmail: z.string().trim().max(254).email().or(z.literal("")).default(""),
  /** Also subscribe the email to the newsletter (with a consent record). Use a clear consent text when on. */
  subscribe: z.boolean().default(false),
  /** After sending, show a download button for this media file (a free guide, price list ...). */
  download: DownloadSchema.default(() => DownloadSchema.parse({})),
});
export type SavedFormConfig = z.infer<typeof SavedFormConfigSchema>;

/** Starting settings per kind; every one can be changed afterwards. */
export function defaultSavedFormConfig(kind: SavedFormKind): SavedFormConfig {
  const base = SavedFormConfigSchema.parse({});
  if (kind === "subscribe") {
    return SavedFormConfigSchema.parse({
      fields: { name: { show: false, required: false, label: "Name" }, message: { show: false, required: false, label: "Message" } },
      submitLabel: "Subscribe",
      successMessage: "Thank you for subscribing!",
      subscribe: true,
      consentText: "You can unsubscribe at any time.",
    });
  }
  if (kind === "lead") {
    return SavedFormConfigSchema.parse({
      fields: { name: { show: true, required: true, label: "Name" }, phone: { show: true, required: false, label: "Phone number" }, message: { show: false, required: false, label: "Message" } },
      submitLabel: "Get it now",
      successMessage: "Thank you! Your download is ready.",
    });
  }
  return base;
}

export const SavedFormHandle = z.string().trim().min(1).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes");

export const SavedFormSummary = z.object({
  id: z.string().uuid(),
  handle: z.string(),
  name: z.string(),
  kind: z.enum(SAVED_FORM_KINDS),
  status: z.enum(["active", "off"]),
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
  delete: oc
    .route({ method: "DELETE", path: "/admin/saved-forms/{id}" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ success: z.boolean() })),
};
