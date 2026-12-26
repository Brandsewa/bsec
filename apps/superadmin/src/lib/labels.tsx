/** Plain names and colours for the states the platform stores, so every page says the same thing. */
import { StatusBadge, type StatusTone } from "@bs/ui";
import { words } from "./format.ts";

type Named = Record<string, readonly [label: string, tone: StatusTone]>;

const STORE_STATUS: Named = {
  provisioning: ["Setting up", "info"],
  active: ["Active", "success"],
  trial: ["Trial", "info"],
  past_due: ["Past due", "warning"],
  suspended: ["Suspended", "destructive"],
  archived: ["Archived", "neutral"],
  closed: ["Closed by owner", "warning"],
  deletion_requested: ["Deletion queued", "destructive"],
  deleted: ["Deleted", "neutral"],
};
const BILLING: Named = {
  paid: ["Paid", "success"],
  trial: ["Trial", "info"],
  past_due: ["Past due", "warning"],
  free: ["Free for life", "brand"],
  test: ["Test plan", "neutral"],
  cancelled: ["Cancelled", "neutral"],
  none: ["No plan", "neutral"],
};
const DOMAIN: Named = {
  requested: ["Requested", "warning"],
  awaiting_dns: ["Waiting for DNS", "warning"],
  verifying: ["Checking", "info"],
  ssl_pending: ["Certificate pending", "info"],
  active: ["Working", "success"],
  degraded: ["Not reachable", "destructive"],
  failed: ["Failed", "destructive"],
  removed: ["Removed", "neutral"],
};
const INVOICE: Named = {
  paid: ["Paid", "success"],
  issued: ["Unpaid", "warning"],
  trial: ["Trial, no charge", "neutral"],
  void: ["Void", "neutral"],
};
const PAYMENT: Named = {
  created: ["Started", "neutral"],
  authorized: ["Authorised", "info"],
  captured: ["Captured", "success"],
  paid: ["Paid", "success"],
  failed: ["Failed", "destructive"],
  refunded: ["Refunded", "neutral"],
};
const SESSION: Named = {
  active: ["Active now", "success"],
  pending_owner_approval: ["Waiting for owner", "warning"],
  denied: ["Refused", "destructive"],
  ended: ["Ended", "neutral"],
  expired: ["Expired", "neutral"],
};
const SIGNUP: Named = {
  started: ["Started", "neutral"],
  subdomain_selected: ["Chose address", "neutral"],
  basics_entered: ["Entered details", "info"],
  credentials_entered: ["Created login", "info"],
  template_chosen: ["Chose theme", "info"],
  plan_chosen: ["Chose plan", "info"],
  store_created: ["Store created", "success"],
  abandoned: ["Left", "neutral"],
};

const KINDS = { store: STORE_STATUS, billing: BILLING, domain: DOMAIN, invoice: INVOICE, payment: PAYMENT, session: SESSION, signup: SIGNUP };
export type StateKind = keyof typeof KINDS;

export const stateLabel = (kind: StateKind, value: string): string => KINDS[kind][value]?.[0] ?? words(value);
/** `[value, label]` pairs for a filter. */
export const stateOptions = (kind: StateKind, only?: readonly string[]): [string, string][] =>
  (only ?? Object.keys(KINDS[kind])).map((v) => [v, stateLabel(kind, v)]);

export function StateBadge({ kind, value }: { kind: StateKind; value: string }) {
  // The label is already written the way it should read, so the badge must not capitalise each word.
  return <StatusBadge tone={KINDS[kind][value]?.[1] ?? "neutral"} label={stateLabel(kind, value)} className="whitespace-nowrap normal-case" />;
}

export const ROLE_LABEL: Record<string, string> = { platform_owner: "Owner", platform_admin: "Admin", platform_support: "Support" };
export const GATEWAY_LABEL: Record<string, string> = { razorpay: "Razorpay", cashfree: "Cashfree", paypal: "PayPal", stripe: "Stripe", cod: "Cash on delivery", manual: "Manual", phonepe: "PhonePe" };
export const gatewayName = (g: string | null | undefined): string => (g ? (GATEWAY_LABEL[g] ?? words(g)) : "None");
export const intervalName = (i: string | null | undefined): string => (i === "yearly" ? "Yearly" : i === "monthly" ? "Monthly" : i ? words(i) : "–");

export const ATTENTION_LABEL = { past_due: "Payment past due", trial_ending: "Trial ends soon", domain_failed: "Domain not working", ready_to_delete: "Ready for manual deletion" } as const;

/** What a domain's check found, in words a store owner would understand. */
export function domainReason(d: { status: string; type: string; routingStatus: string | null; failureReason: string | null; sslStatus: string | null }): string {
  if (d.type !== "custom") return "Free address, always on.";
  if (d.failureReason) return d.failureReason;
  if (d.routingStatus === "dns_missing") return "No DNS record found yet. The store owner still has to add it.";
  if (d.routingStatus === "dns_wrong") return "The DNS record points somewhere else.";
  if (d.status === "active") return "Working and secured.";
  if (d.routingStatus === "dns_ok") return "The DNS record is right. Waiting for the certificate.";
  if (d.status === "ssl_pending") return "Waiting for the security certificate.";
  return "Waiting for the store owner to add the DNS records.";
}

const ACTIONS: Record<string, string> = {
  "access.reset_authenticator": "Reset an authenticator",
  "access.restore": "Restored an account",
  "access.revoke_agent": "Removed an AI agent's access",
  "access.sign_out": "Signed an account out",
  "access.suspend": "Suspended an account",
  "audit_log.archive": "Archived audit entries",
  "audit_log.unarchive": "Brought back audit entries",
  "backup.drill_recorded": "Recorded a restore drill",
  "backup.settings_updated": "Changed backup alerts",
  "billing.live_test_lock": "Changed the live payment lock",
  "billing.refund_checked": "Checked a refund",
  "billing.refund_requested": "Started a refund",
  "billing.reset": "Reset billing",
  "billing.store_reset": "Reset a store's billing",
  "billing.subscription_cancel_requested_by_staff": "Cancelled automatic payment",
  "billing.test_plan_saved": "Saved a billing test plan",
  "domain.recheck": "Checked a domain",
  "domain.set_primary": "Changed the main address",
  "feature_flag.restore": "Brought back a feature switch",
  "feature_flag.retire": "Made a feature permanent",
  "feature_flag.update": "Changed a feature flag",
  "plan.compare_table.update": "Changed the plan comparison",
  "plan_change_request.approved": "Approved a plan request",
  "plan_change_request.declined": "Declined a plan request",
  "platform.reset": "Deleted every store",
  "platform_account.revoke_other_sessions": "Signed out other devices",
  "platform_account.revoke_session": "Signed out a device",
  "platform_account.update_profile": "Changed their profile",
  "platform_app_settings.update": "Changed marketplace settings",
  "platform_billing.plans_synced": "Synced plans with the gateway",
  "platform_billing.tested": "Tested the billing connection",
  "platform_billing.updated": "Changed billing settings",
  "platform_settings.login_panel": "Changed the sign-in page",
  "platform_settings.update": "Changed platform settings",
  "platform_staff.deactivate": "Deactivated a staff member",
  "platform_staff.invitation_accepted": "Accepted a staff invitation",
  "platform_staff.invite": "Invited a staff member",
  "platform_staff.mfa_enrolled": "Set up an authenticator",
  "platform_staff.mfa_reset": "Reset an authenticator",
  "platform_staff.password_reset": "Reset a password",
  "platform_staff.reactivate": "Reactivated a staff member",
  "platform_staff.update_role": "Changed a staff role",
  "promotion.archived": "Archived a promotion",
  "promotion.cancelled": "Cancelled a promotion",
  "promotion.created": "Created a promotion",
  "promotion.deleted": "Deleted a promotion",
  "promotion.ended": "Promotion ended",
  "promotion.granted": "Gave a promotion",
  "promotion.redeemed": "Used a promotion code",
  "promotion.restored": "Restored a promotion",
  "promotion.updated": "Changed a promotion",
  "support_session.elevate_write": "Allowed changes in a support session",
  "support_session.end": "Ended a support session",
  "support_session.extend": "Extended a support session",
  "support_session.request": "Started a support session",
  "system.retry_job": "Ran a failed job again",
  "system.retry_webhook": "Processed a webhook again",
  "tenant.activate": "Activated the store without payment",
  "tenant.add_note": "Added a note",
  "tenant.archive": "Archived the store",
  "tenant.bulk_suspend": "Suspended several stores",
  "tenant.bulk_tier_change": "Changed the size of several stores",
  "tenant.change_plan": "Changed the plan",
  "tenant.custom_domain_requested": "Asked for a custom domain",
  "tenant.deleted": "Deleted the store",
  "tenant.deletion_cancelled": "Cancelled the deletion",
  "tenant.deletion_scheduled": "Queued the store for deletion",
  "tenant.export_downloaded": "Downloaded store data",
  "tenant.export_generated": "Exported store data",
  "tenant.extend_trial": "Extended the trial",
  "tenant.feature_cleared": "Removed a store feature setting",
  "tenant.feature_set": "Set a store feature",
  "tenant.limit_cleared": "Removed a store limit",
  "tenant.limit_set": "Set a store limit",
  "tenant.provisioned": "Created the store",
  "tenant.purge_approved": "Approved permanent deletion",
  "tenant.restore": "Restored the store",
  "tenant.restored_from_deleted": "Restored a deleted store",
  "tenant.suspend": "Suspended the store",
  "tenant.transfer_ownership": "Transferred ownership",
  "tenant.update_note": "Changed a note",
};
/** An audit action in words. The code is still shown in the entry's detail. */
export const actionLabel = (action: string): string => ACTIONS[action] ?? words(action);
