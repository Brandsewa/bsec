/**
 * The staff invitation email. The link token is a one-time secret, so it travels through the job queue encrypted
 * (AGENTS.md rule 7) and is never written to a log. The send happens in the worker (ADR-006).
 */
import { createHash } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { schema, withTenant, QUEUE_NAMES, type Db } from "@bs/db";
import { decryptSecret, encryptSecret, type EncryptedSecret } from "@bs/payments";
import type { Runtime } from "../runtime.ts";
import type { Logger } from "../logger.ts";
import { adminBase } from "../notifications/dispatcher.ts";
import { loadPlatformBranding } from "../notifications/branding-loader.ts";
import { renderEmail } from "../system/email-templates.ts";
import { sendPlatformEmail } from "../system/platform-mailer.ts";

export interface StaffInviteEmailJob {
  tenantId: string;
  invitationId: string;
  token: EncryptedSecret;
}

export async function queueStaffInviteEmail(rt: Runtime, input: { tenantId: string; invitationId: string; token: string | undefined }): Promise<boolean> {
  if (!rt._jobs || !input.token) return false;
  try {
    const job: StaffInviteEmailJob = { tenantId: input.tenantId, invitationId: input.invitationId, token: encryptSecret(input.token) };
    return (await rt._jobs.send(QUEUE_NAMES.STAFF_INVITE_EMAIL, job)) !== null;
  } catch {
    return false;
  }
}

const ROLE_LABELS: Record<string, string> = {
  store_owner: "an owner",
  store_admin: "an admin",
  store_finance: "finance",
  store_staff: "staff",
  store_marketer: "a marketer",
  store_developer: "a developer",
};

export async function handleStaffInviteEmailJob(db: Db, log: Logger, job: StaffInviteEmailJob): Promise<void> {
  const { tenantId, invitationId } = job;
  const token = decryptSecret(job.token);
  const tokenHash = createHash("sha256").update(token).digest("hex");

  const [invitation] = await withTenant(db, tenantId, (tx) =>
    tx
      .select({ email: schema.staffInvitations.email, roleName: schema.roles.name, tokenHash: schema.staffInvitations.tokenHash })
      .from(schema.staffInvitations)
      .innerJoin(schema.roles, and(eq(schema.roles.tenantId, schema.staffInvitations.tenantId), eq(schema.roles.id, schema.staffInvitations.roleId)))
      .where(
        and(
          eq(schema.staffInvitations.tenantId, tenantId),
          eq(schema.staffInvitations.id, invitationId),
          isNull(schema.staffInvitations.acceptedAt),
          gt(schema.staffInvitations.expiresAt, new Date()),
        ),
      )
      .limit(1),
  );
  // Revoked, accepted, expired, or replaced by a newer link: nothing to send.
  if (!invitation || invitation.tokenHash !== tokenHash) return;

  const eventRef = `staff_invite_${invitationId}_${tokenHash.slice(0, 16)}`;
  const [alreadySent] = await withTenant(db, tenantId, (tx) =>
    tx.select({ id: schema.emailLog.id }).from(schema.emailLog).where(and(eq(schema.emailLog.tenantId, tenantId), eq(schema.emailLog.eventRef, eventRef), eq(schema.emailLog.status, "sent"))).limit(1),
  );
  if (alreadySent) return;

  const [tenant] = await db.select({ name: schema.tenants.name }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1);
  const storeName = tenant?.name ?? "a store";
  const base = adminBase();
  const to = String(invitation.email);
  const subject = `You are invited to manage ${storeName}`;
  const rendered = renderEmail(
    "staff_invite",
    { storeName: "Brand Sewa", baseUrl: base, branding: await loadPlatformBranding(db) },
    { inviteUrl: `${base}/accept-invite?store=${tenantId}&token=${token}`, inviteStoreName: storeName, inviteRole: ROLE_LABELS[invitation.roleName] ?? "a team member" },
    subject,
  );
  // The platform's per-address rate limit stays on: a store must not be able to flood someone with invitations.
  const sent = await sendPlatformEmail(db, { tenantId, to, template: "staff_invite", subject, html: rendered.html, text: rendered.text });
  await withTenant(db, tenantId, (tx) =>
    tx.insert(schema.emailLog).values({
      tenantId,
      template: "staff_invite",
      toEmail: to,
      subject,
      status: sent.status,
      eventRef,
      eventKey: "staff_invite",
      channel: "email",
      error: sent.error ?? null,
      sentAt: sent.status === "sent" ? new Date() : null,
    }),
  );
  if (sent.status === "failed" && !/not configured|disabled|rate limit|too many/i.test(sent.error ?? "")) {
    log.warn({ invitationId }, "staff invitation email failed, will retry");
    throw new Error(`Staff invitation email failed: ${sent.error}`);
  }
}
