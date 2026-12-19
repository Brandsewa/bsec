import { and, eq } from "drizzle-orm";
import { schema, withTenant, QUEUE_NAMES } from "@bs/db";
import type { SavedFormConfig, SavedFormKind } from "@bs/contracts";
import type { BlockFormData } from "@bs/blocks";
import type { Runtime } from "../runtime.ts";
import type { TenantContext } from "../context.ts";
import { checkRateLimit, RateLimitExceededError } from "../system/rate-limit.ts";
import { sanitizePlainText } from "../review-services.ts";
import type { NotifyInput } from "../notifications/dispatcher.ts";
import { resolvePublicMediaUrl } from "../media/connection.ts";
import { publicMediaUrl } from "../media/storage.ts";
import { parseSavedFormConfig } from "../admin/forms.ts";
import { subscribeNewsletter } from "./newsletter.ts";

type Tx = Parameters<Parameters<typeof withTenant>[2]>[0];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What the storefront may know about a saved form: no recipient address, no media ids. `null` = missing or switched off. */
export function toBlockFormData(row: { handle: string; name: string; kind: string; config: unknown }): BlockFormData {
  const kind = row.kind as SavedFormKind;
  const c = parseSavedFormConfig(row.config, kind);
  return {
    handle: row.handle,
    name: row.name,
    kind,
    fields: {
      name: c.fields.name,
      emailLabel: c.fields.emailLabel,
      phone: c.fields.phone,
      dropdown: { ...c.fields.dropdown, options: c.fields.dropdown.options },
      message: c.fields.message,
    },
    submitLabel: c.submitLabel,
    successMessage: c.successMessage,
    consentText: c.consentText,
  };
}

/** Active forms by handle for the blocks on one page, read inside the page's own transaction. */
export async function loadFormsForBlocks(tx: Tx, tenantId: string, handles: string[]): Promise<Map<string, BlockFormData>> {
  const out = new Map<string, BlockFormData>();
  for (const handle of new Set(handles)) {
    const [r] = await tx
      .select()
      .from(schema.savedForms)
      .where(and(eq(schema.savedForms.tenantId, tenantId), eq(schema.savedForms.handle, handle), eq(schema.savedForms.status, "active")))
      .limit(1);
    if (r) out.set(handle, toBlockFormData(r));
  }
  return out;
}

export interface SubmitSavedFormInput {
  handle: string;
  name?: string | undefined;
  email: string;
  phone?: string | undefined;
  /** One choice, or several joined with ", " for a multi-select dropdown. */
  choice?: string | undefined;
  message?: string | undefined;
  /** A hidden field real visitors leave empty; bots fill it. */
  honeypot?: string | undefined;
  ip?: string | undefined;
}

export interface SubmitSavedFormResult {
  success: true;
  successMessage: string;
  /** Present when the form gives a download after sending. */
  download?: { url: string; label: string } | undefined;
}

function bad(message: string): never {
  throw new Error(`Bad Request: ${message}`);
}

/**
 * Stores a submission of a saved form. Every rule comes from the SAVED form (which fields exist, which are required, the
 * recipient, the newsletter and download options); the browser only sends the visitor's answers. Public input: plain text only,
 * links stripped, honeypot and a per-connection rate limit.
 */
export async function submitSavedForm(rt: Runtime, tenantId: string, input: SubmitSavedFormInput): Promise<SubmitSavedFormResult> {
  const db = rt._db.db;
  const handle = input.handle.trim().toLowerCase().slice(0, 60);

  const form = await withTenant(db, tenantId, async (tx) => {
    const [r] = await tx
      .select()
      .from(schema.savedForms)
      .where(and(eq(schema.savedForms.tenantId, tenantId), eq(schema.savedForms.handle, handle), eq(schema.savedForms.status, "active")))
      .limit(1);
    return r ?? null;
  });
  if (!form) throw new Error("Not Found: This form is not available.");
  const config: SavedFormConfig = parseSavedFormConfig(form.config, form.kind as SavedFormKind);

  // Bots get a quiet success and nothing is stored.
  if (input.honeypot && input.honeypot.trim() !== "") return { success: true, successMessage: config.successMessage };

  if (input.ip && input.ip !== "unknown") {
    const key = `saved_form:ip:${tenantId}:${input.ip}`;
    const res = await checkRateLimit(db, { key, limit: 8, windowSeconds: 3600 });
    if (!res.allowed) throw new RateLimitExceededError("Too many messages from this connection. Please try again later.", res.retryAfter, 8, key);
  }

  const f = config.fields;
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) bad("Please enter a valid email address.");

  const name = f.name.show && input.name ? sanitizePlainText(input.name).slice(0, 120) : "";
  if (f.name.show && f.name.required && !name) bad(`Please enter your ${f.name.label.toLowerCase()}.`);

  const phone = f.phone.show && input.phone ? input.phone.replace(/[^0-9+ ]/g, "").slice(0, 20) : "";
  if (f.phone.show && f.phone.required && !phone) bad(`Please enter your ${f.phone.label.toLowerCase()}.`);

  let choice: string | null = null;
  if (f.dropdown.show && f.dropdown.options.length > 0) {
    const picked = (input.choice ?? "").split(",").map((c) => c.trim()).filter(Boolean);
    const allowed = new Set(f.dropdown.options);
    if (picked.length === 0 || picked.some((p) => !allowed.has(p))) bad(`Please choose from the ${f.dropdown.label.toLowerCase()} list.`);
    if (!f.dropdown.multiple && picked.length > 1) bad(`Please choose one ${f.dropdown.label.toLowerCase()}.`);
    choice = picked.join(", ");
  }

  const message = f.message.show && input.message ? sanitizePlainText(input.message).slice(0, 4000) : "";
  if (f.message.show && f.message.required && !message) bad(`Please fill in the ${f.message.label.toLowerCase()}.`);

  const recipient = config.recipientEmail && EMAIL.test(config.recipientEmail) ? config.recipientEmail.toLowerCase() : null;
  const choiceLabel = choice ? f.dropdown.label : null;

  const saved = await withTenant(db, tenantId, async (tx) => {
    const [row] = await tx
      .insert(schema.formSubmissions)
      .values({
        tenantId,
        formId: form.id,
        formName: form.name.slice(0, 80),
        name,
        email,
        phone: phone || null,
        choice,
        choiceLabel,
        message: message || null,
        recipientEmail: recipient,
      })
      .returning({ id: schema.formSubmissions.id, reference: schema.formSubmissions.reference });
    return row;
  });

  if (config.subscribe) {
    const ctx: TenantContext = { tenantId, storeStatus: "live", actor: { type: "anonymous" }, roles: [], permissions: [], requestId: crypto.randomUUID() };
    try {
      await subscribeNewsletter(rt, ctx, { email, source: "storefront_form" });
    } catch {
      // The submission is saved; a consent-write problem must not tell the visitor the form failed.
    }
  }

  if (saved && rt._jobs) {
    const lines = [
      `Submission #${saved.reference} from the ${form.name}.`,
      ...(name ? [`Name: ${name}`] : []),
      `Email: ${email}`,
      ...(phone ? [`Phone: ${phone}`] : []),
      ...(choice ? [`${choiceLabel ?? "Choice"}: ${choice}`] : []),
      ...(message ? [`Message: ${message}`] : []),
      ...(config.subscribe ? ["Subscribed to the newsletter."] : []),
    ];
    try {
      await rt._jobs.send(QUEUE_NAMES.NOTIFICATION_DISPATCH, {
        eventKey: "store_form_submission",
        tenantId,
        eventRef: `form_submission_${saved.id}`,
        title: `New ${form.name} submission #${saved.reference}`,
        body: `${name || email} (${email}) submitted ${form.name}.`,
        link: `/form-submissions?q=${saved.reference}`,
        ctaLabel: "View submission",
        emailLines: lines,
        ...(recipient ? { legacyExtraEmails: [recipient] } : {}),
      } satisfies NotifyInput);
    } catch {
      // The submission is saved and in the inbox; a queue problem must not tell the visitor it failed.
    }
  }

  let download: SubmitSavedFormResult["download"];
  if (config.download.mediaId) {
    const url = await withTenant(db, tenantId, async (tx) => {
      const [m] = await tx
        .select({ storageKey: schema.media.storageKey, storageConnectionId: schema.media.storageConnectionId })
        .from(schema.media)
        .where(and(eq(schema.media.tenantId, tenantId), eq(schema.media.id, config.download.mediaId as string)))
        .limit(1);
      return m ?? null;
    });
    // The store's storage connection first; the environment address covers local and staging stacks without one.
    const publicUrl = url ? ((await resolvePublicMediaUrl(db, url.storageKey, url.storageConnectionId)) ?? publicMediaUrl(url.storageKey)) : undefined;
    if (publicUrl) download = { url: publicUrl, label: config.download.buttonLabel };
  }

  return { success: true, successMessage: config.successMessage, ...(download ? { download } : {}) };
}
