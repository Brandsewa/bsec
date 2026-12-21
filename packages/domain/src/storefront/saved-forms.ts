import { and, eq } from "drizzle-orm";
import { schema, withTenant, QUEUE_NAMES } from "@bs/db";
import { FORM_FIELD_DEFAULT_LABEL, formRecipients, type FormFieldElement, type SavedFormConfig, type SavedFormKind } from "@bs/contracts";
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

const DEFAULT_LABEL = FORM_FIELD_DEFAULT_LABEL;

/**
 * What the storefront may know about a saved form: the elements and look, the response type and message, a redirect address.
 * No recipient address and no media ids (the download link is only given after a real submission).
 */
export function toBlockFormData(row: { handle: string; name: string; kind: string; config: unknown }): BlockFormData {
  const kind = row.kind as SavedFormKind;
  const c = parseSavedFormConfig(row.config, kind);
  return {
    handle: row.handle,
    name: row.name,
    kind,
    elements: c.elements.map((e) =>
      e.type === "field"
        ? { id: e.id, type: "field" as const, kind: e.kind, label: e.label || DEFAULT_LABEL[e.kind], placeholder: e.placeholder, required: e.kind === "email" ? true : e.required, width: e.width, options: e.options, multiple: e.multiple }
        : { id: e.id, type: e.type, text: e.text },
    ),
    submitLabel: c.submitLabel,
    consentText: c.consentText,
    response: { type: c.response.type, message: c.response.message, redirectUrl: c.response.type === "redirect" ? c.response.redirectUrl : "", downloadLabel: c.response.download.buttonLabel },
    style: c.style,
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
  /** The visitor's answers by element id. A dropdown with several choices joins them with ", "; a checkbox sends "on" when ticked. */
  values: Record<string, string | undefined>;
  /** A hidden field real visitors leave empty; bots fill it. */
  honeypot?: string | undefined;
  ip?: string | undefined;
}

export interface SubmitSavedFormResult {
  success: true;
  response: {
    type: "message" | "download" | "redirect";
    message: string;
    redirectUrl?: string | undefined;
    /** Present when the form gives a download after sending. */
    download?: { url: string; label: string } | undefined;
  };
}

function bad(message: string): never {
  throw new Error(`Bad Request: ${message}`);
}

const TRUTHY = new Set(["on", "true", "yes", "1"]);

/** One answer, checked against its element. Returns "" for an optional empty answer. */
function readAnswer(el: FormFieldElement, raw: string | undefined): string {
  const label = el.label || DEFAULT_LABEL[el.kind];
  const required = el.kind === "email" ? true : el.required;
  const value = (raw ?? "").toString();
  let out: string;
  switch (el.kind) {
    case "email": {
      out = value.trim().toLowerCase();
      if (out && (!EMAIL.test(out) || out.length > 254)) bad("Please enter a valid email address.");
      break;
    }
    case "phone":
      out = value.replace(/[^0-9+ ]/g, "").trim().slice(0, 20);
      break;
    case "long_text":
      out = sanitizePlainText(value).slice(0, 4000);
      break;
    case "address":
      out = sanitizePlainText(value).slice(0, 600);
      break;
    case "dropdown": {
      const picked = value.split(",").map((c) => c.trim()).filter(Boolean);
      const allowed = new Set(el.options);
      if (picked.some((p) => !allowed.has(p))) bad(`Please choose from the "${label}" list.`);
      if (!el.multiple && picked.length > 1) bad(`Please choose one option for "${label}".`);
      out = picked.join(", ");
      break;
    }
    case "checkbox":
    case "consent":
      out = TRUTHY.has(value.trim().toLowerCase()) ? "Yes" : "";
      break;
    default:
      out = sanitizePlainText(value).slice(0, 120);
  }
  if (required && !out) bad(el.kind === "checkbox" || el.kind === "consent" ? `Please tick "${label}".` : `Please fill in "${label}".`);
  return out;
}

/**
 * Stores a submission of a saved form. Every rule comes from the SAVED form (which elements exist, which are required, the
 * recipient, the newsletter and the response); the browser only sends the visitor's answers. Public input: plain text only,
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
  const plainResponse = (): SubmitSavedFormResult => ({ success: true, response: { type: "message", message: config.response.message } });

  // Bots get a quiet success and nothing is stored.
  if (input.honeypot && input.honeypot.trim() !== "") return plainResponse();

  if (input.ip && input.ip !== "unknown") {
    const key = `saved_form:ip:${tenantId}:${input.ip}`;
    const res = await checkRateLimit(db, { key, limit: 8, windowSeconds: 3600 });
    if (!res.allowed) throw new RateLimitExceededError("Too many messages from this connection. Please try again later.", res.retryAfter, 8, key);
  }

  const answers: Array<{ id: string; kind: string; label: string; value: string }> = [];
  for (const el of config.elements) {
    if (el.type !== "field") continue;
    const value = readAnswer(el, input.values[el.id]);
    if (value) answers.push({ id: el.id, kind: el.kind, label: el.label || DEFAULT_LABEL[el.kind], value });
  }
  const first = (kind: string) => answers.find((a) => a.kind === kind);
  const email = first("email")?.value;
  if (!email) bad("Please enter a valid email address.");
  const name = [first("first_name")?.value, first("last_name")?.value].filter(Boolean).join(" ");
  const phone = first("phone")?.value ?? "";
  const message = first("long_text")?.value ?? "";
  const dropdown = first("dropdown");

  const recipients = formRecipients(config).filter((e) => EMAIL.test(e));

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
        choice: dropdown?.value ?? null,
        choiceLabel: dropdown?.label ?? null,
        message: message || null,
        answers,
        recipientEmail: recipients.length > 0 ? recipients.join(", ") : null,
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
      ...answers.map((a) => `${a.label}: ${a.value}`),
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
        ...(recipients.length > 0 ? { legacyExtraEmails: recipients } : {}),
      } satisfies NotifyInput);
    } catch {
      // The submission is saved and in the inbox; a queue problem must not tell the visitor it failed.
    }
  }

  const r = config.response;
  if (r.type === "redirect" && r.redirectUrl) return { success: true, response: { type: "redirect", message: r.message, redirectUrl: r.redirectUrl } };
  if (r.type === "download") {
    let url = r.download.url || undefined;
    if (r.download.mediaId) {
      const m = await withTenant(db, tenantId, async (tx) => {
        const [row] = await tx
          .select({ storageKey: schema.media.storageKey, storageConnectionId: schema.media.storageConnectionId })
          .from(schema.media)
          .where(and(eq(schema.media.tenantId, tenantId), eq(schema.media.id, r.download.mediaId as string)))
          .limit(1);
        return row ?? null;
      });
      // The store's storage connection first; the environment address covers local and staging stacks without one.
      if (m) url = (await resolvePublicMediaUrl(db, m.storageKey, m.storageConnectionId)) ?? publicMediaUrl(m.storageKey) ?? url;
    }
    if (url) return { success: true, response: { type: "download", message: r.message, download: { url, label: r.download.buttonLabel } } };
  }
  return { success: true, response: { type: "message", message: r.message } };
}
