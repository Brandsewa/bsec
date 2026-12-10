import { sql } from "drizzle-orm";
import { schema, withTenant, QUEUE_NAMES } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { checkRateLimit, RateLimitExceededError } from "../system/rate-limit.ts";
import { sanitizePlainText } from "../review-services.ts";
import type { NotifyInput } from "../notifications/dispatcher.ts";

export interface SubmitContactFormInput {
  formName?: string | undefined;
  name: string;
  email: string;
  phone?: string | undefined;
  /** One choice, or several joined with ", " for a multi-select dropdown (choices themselves cannot hold a comma). */
  choice?: string | undefined;
  choiceLabel?: string | undefined;
  message?: string | undefined;
  /** Where the form was set up to send submissions (the Contact form block's setting); empty = the store's admin email. */
  recipientEmail?: string | undefined;
  /** A hidden field real visitors leave empty; bots fill it. */
  honeypot?: string | undefined;
  ip?: string | undefined;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Stores a storefront contact-form submission in the admin inbox. Public input: plain text only, links stripped, honeypot and a
 * per-connection rate limit. The store is told through the notification manager (owner and admins, plus the addresses set under
 * Staff alerts), and also at the form's own address when the store really saved one.
 */
export async function submitContactForm(rt: Runtime, tenantId: string, input: SubmitContactFormInput): Promise<{ success: true }> {
  if (input.honeypot && input.honeypot.trim() !== "") return { success: true }; // silently drop bots
  const db = rt._db.db;
  if (input.ip && input.ip !== "unknown") {
    const key = `contact_form:ip:${tenantId}:${input.ip}`;
    const res = await checkRateLimit(db, { key, limit: 8, windowSeconds: 3600 });
    if (!res.allowed) throw new RateLimitExceededError("Too many messages from this connection. Please try again later.", res.retryAfter, 8, key);
  }
  const name = sanitizePlainText(input.name).slice(0, 120);
  const email = input.email.trim().toLowerCase();
  if (!name) throw new Error("Bad Request: Please enter your name.");
  if (!EMAIL.test(email) || email.length > 254) throw new Error("Bad Request: Please enter a valid email address.");
  const recipient = input.recipientEmail?.trim().toLowerCase();
  const phone = input.phone ? input.phone.replace(/[^0-9+ ]/g, "").slice(0, 20) : null;

  const formName = sanitizePlainText(input.formName ?? "Contact form").slice(0, 80) || "Contact form";
  const choice = input.choice ? sanitizePlainText(input.choice).slice(0, 600) || null : null;
  const choiceLabel = choice && input.choiceLabel ? sanitizePlainText(input.choiceLabel).slice(0, 60) || null : null;
  const message = input.message ? sanitizePlainText(input.message).slice(0, 4000) || null : null;

  const { saved, formAddress } = await withTenant(db, tenantId, async (tx) => {
    // The address arrives from the visitor's browser, so it is only used when it is one the store itself saved in a
    // form on its pages. Otherwise anyone could send mail through the platform to any address.
    let formAddress: string | null = null;
    const claimed = input.recipientEmail?.trim();
    if (claimed && recipient && EMAIL.test(recipient)) {
      const found = await tx.execute(sql`
        SELECT 1 FROM ${schema.pageVersions}
        WHERE ${schema.pageVersions.tenantId} = ${tenantId}
          AND jsonb_path_exists(${schema.pageVersions.document}, '$.**.recipientEmail ? (@ == $address)', jsonb_build_object('address', ${claimed}::text))
        LIMIT 1`);
      if (found.rows.length > 0) formAddress = recipient;
    }
    const [saved] = await tx
      .insert(schema.formSubmissions)
      .values({ tenantId, formName, name, email, phone: phone || null, choice, choiceLabel, message, recipientEmail: formAddress })
      .returning({ id: schema.formSubmissions.id, reference: schema.formSubmissions.reference });
    return { saved, formAddress };
  });

  if (saved && rt._jobs) {
    const lines = [
      `Submission #${saved.reference} from the ${formName}.`,
      `Name: ${name}`,
      `Email: ${email}`,
      ...(phone ? [`Phone: ${phone}`] : []),
      ...(choice ? [`${choiceLabel ?? "Choice"}: ${choice}`] : []),
      ...(message ? [`Message: ${message}`] : []),
    ];
    try {
      await rt._jobs.send(QUEUE_NAMES.NOTIFICATION_DISPATCH, {
        eventKey: "store_form_submission",
        tenantId,
        eventRef: `form_submission_${saved.id}`,
        title: `New ${formName} submission #${saved.reference}`,
        body: `${name} (${email}) sent a message.`,
        link: `/form-submissions?q=${saved.reference}`,
        ctaLabel: "View submission",
        emailLines: lines,
        ...(formAddress ? { legacyExtraEmails: [formAddress] } : {}),
      } satisfies NotifyInput);
    } catch {
      // The submission is saved and in the inbox; a queue problem must not tell the visitor it failed.
    }
  }
  return { success: true };
}
