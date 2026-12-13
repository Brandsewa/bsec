import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { AlertTriangle, ShieldCheck, Users } from "lucide-react";
import { EmptyState, PageSkeleton, TableSkeleton, toast } from "@bs/ui";
import { Button } from "@bs/ui";
import { Input } from "@bs/ui";
import { ConfirmDialog } from "@bs/ui";
import { Field } from "@bs/ui";
import { SettingsCard, SettingsPageFrame } from "../../../components/settings/settings-page.tsx";
import { SimpleSelect } from "@bs/ui";
import { orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { useCreateIntent } from "../../../lib/url-intents.ts";
import { RoleEditor } from "../../../components/team/role-editor.tsx";
import { roleDescription, roleDisplayName } from "../../../lib/access-summary.ts";

export const Route = createFileRoute("/_store/settings/users")({
  pendingComponent: () => <PageSkeleton />,
  component: UsersSettingsPage,
});

const TITLE = "Users & accounts";
const DESCRIPTION = "People who can sign in to this store's admin, and what they can do.";

export function UsersSettingsPage() {
  const queryClient = useQueryClient();
  let store: { tenantId: string; permissions?: string[] } | undefined;
  try {
    const ctx = Route.useRouteContext() as Record<string, unknown> | undefined;
    if (ctx && typeof ctx === "object" && "store" in ctx) {
      store = ctx.store as { tenantId: string; permissions?: string[] };
    }
  } catch {
    // In isolated unit tests where parent route tree is not mounted
    store = undefined;
  }
  // Nobody can suspend, remove or re-role themselves, so their own row offers no controls.
  const account = useQuery(orpc.admin.account.get.queryOptions());
  const members = useQuery(orpc.admin.memberships.list.queryOptions());
  const roles = useQuery(orpc.admin.memberships.roles.queryOptions());
  const invitations = useQuery(orpc.admin.memberships.invitations.queryOptions());
  const invite = useMutation(orpc.admin.memberships.invite.mutationOptions());
  const setRole = useMutation(orpc.admin.memberships.setRole.mutationOptions());
  const remove = useMutation(orpc.admin.memberships.remove.mutationOptions());
  const revoke = useMutation(orpc.admin.memberships.revokeInvitation.mutationOptions());
  const setStatus = useMutation(orpc.admin.memberships.setStatus.mutationOptions());

  const [email, setEmail] = useState("");
  useCreateIntent("staff.manage", () => document.getElementById("inviteEmail")?.focus());
  const [roleId, setRoleId] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [linkEmailed, setLinkEmailed] = useState<string | null>(null);
  const [toRemove, setToRemove] = useState<{ id: string; email: string } | null>(null);

  const roleList = roles.data ?? [];
  // Only roles this person may hand out; the least powerful everyday role is preselected.
  const assignable = roleList.filter((r) => r.assignable);
  const effectiveRoleId = roleId || assignable.find((r) => r.name === "store_staff")?.id || assignable[0]?.id || "";
  const roleOptions = assignable.map((r) => ({ value: r.id, label: roleDisplayName(r.name) }));
  const inviteDescription = roleDescription(roleList.find((r) => r.id === effectiveRoleId)?.name ?? "");

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: orpc.admin.memberships.key() });
  }

  function onInvite(e: FormEvent) {
    e.preventDefault();
    sendInvite(email.trim(), effectiveRoleId);
  }

  /** Inviting an address again replaces its invitation, which is also how a link is resent. */
  function sendInvite(address: string, role: string) {
    invite.mutate(
      { email: address, roleId: role },
      {
        onSuccess: (res) => {
          setEmail("");
          if (res.token && store) {
            setLink(`${window.location.origin}/accept-invite?store=${store.tenantId}&token=${res.token}`);
          }
          setLinkEmailed(res.emailQueued ? address : null);
          toast.success(res.emailQueued ? `Invitation emailed to ${address}` : "Invitation created");
          refresh();
        },
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  }

  const loading = members.isLoading || roles.isLoading;
  const failed = members.isError || roles.isError;

  if (loading) {
    return (
      <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
        <SettingsCard>
          <TableSkeleton rows={4} columns={3} />
        </SettingsCard>
      </SettingsPageFrame>
    );
  }
  if (failed) {
    return (
      <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
        <SettingsCard>
          <EmptyState
            icon={AlertTriangle}
            title="Could not load users"
            description={errorMessage(members.error ?? roles.error)}
            action={
              <Button
                onClick={() => {
                  void members.refetch();
                  void roles.refetch();
                }}
              >
                Try again
              </Button>
            }
          />
        </SettingsCard>
      </SettingsPageFrame>
    );
  }

  const memberList = members.data ?? [];
  const pending = invitations.data ?? [];
  const ownerMembers = memberList.filter((m) => m.roleName === "store_owner");

  return (
    <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
      {/* Read-only Store Owner identity summary */}
      <SettingsCard
        title="Store owner"
        description="Holds primary administrative and billing authority"
      >
        <div className="rounded-lg border border-border bg-card p-4">
          {ownerMembers.length === 0 ? (
            <p className="text-xs text-muted-foreground">Owner identity not determined.</p>
          ) : (
            <div className="grid gap-3">
              {ownerMembers.map((owner) => (
                <div key={owner.id} className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div className="grid">
                    <span className="text-xs font-semibold text-foreground">{owner.name || owner.email}</span>
                    <span className="text-xs text-muted-foreground">{owner.email}</span>
                  </div>
                  <span className="ml-auto inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-foreground">
                    Store Owner
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </SettingsCard>

      <SettingsCard
        title="Members"
        description="Staff with active access to this store admin"
      >
        {memberList.length === 0 ? (
          <EmptyState icon={Users} title="No members yet" description="Invite someone below." />
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {memberList.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="grid">
                  <span className="text-xs font-medium text-foreground">{m.name || m.email}</span>
                  <span className="text-xs text-muted-foreground">{m.email}</span>
                </div>
                <div className="flex items-center gap-2">
                  {m.status === "suspended" ? <span className="text-[11px] text-muted-foreground">Suspended</span> : null}
                  {m.userId !== account.data?.id && assignable.some((r) => r.id === m.roleId) ? (
                  <>
                  <SimpleSelect
                    ariaLabel={`Role for ${m.email}`}
                    className="w-32"
                    value={m.roleId ?? ""}
                    options={roleOptions}
                    onChange={(v) =>
                      setRole.mutate(
                        { id: m.id, roleId: v },
                        {
                          onSuccess: () => {
                            toast.success("Role updated");
                            refresh();
                          },
                          onError: (err) => {
                            toast.error(errorMessage(err));
                            refresh();
                          },
                        },
                      )
                    }
                  />
                  {m.status === "active" || m.status === "suspended" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={setStatus.isPending}
                      onClick={() =>
                        setStatus.mutate(
                          { id: m.id, status: m.status === "active" ? "suspended" : "active" },
                          {
                            onSuccess: () => {
                              toast.success(m.status === "active" ? "Member suspended" : "Member restored");
                              refresh();
                            },
                            onError: (err) => toast.error(errorMessage(err)),
                          },
                        )
                      }
                    >
                      {m.status === "active" ? "Suspend" : "Restore"}
                    </Button>
                  ) : null}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={remove.isPending}
                    onClick={() => setToRemove({ id: m.id, email: m.email ?? m.name ?? "this member" })}
                  >
                    Remove
                  </Button>
                  </>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {roleDisplayName(m.roleName ?? "")}
                      {m.userId === account.data?.id ? " (you)" : ""}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>

      <SettingsCard
        title="Invite someone"
        description="Invited staff will receive a single-use setup link"
      >
        <form onSubmit={onInvite} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-end">
          <Field id="inviteEmail" label="Email">
            <Input id="inviteEmail" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field id="inviteRole" label="Role">
            <SimpleSelect id="inviteRole" value={effectiveRoleId} options={roleOptions} onChange={setRoleId} />
          </Field>
          <Button type="submit" disabled={invite.isPending || !email || !effectiveRoleId}>
            {invite.isPending ? "Creating…" : "Create invite"}
          </Button>
        </form>
        <p className="mt-2 text-xs text-muted-foreground">{inviteDescription}</p>
        {link ? (
          <div className="mt-3 grid gap-2 rounded-lg border border-border bg-muted/30 p-3">
            <p className="text-xs text-foreground">
              {linkEmailed
                ? `We are emailing the invitation to ${linkEmailed}. You can also share this one-time link yourself (valid for 7 days):`
                : "The invitation email could not be sent. Share this one-time link with the member (valid for 7 days):"}
            </p>
            <div className="flex gap-2">
              <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(link).then(
                    () => toast.success("Link copied"),
                    () => toast.error("Could not copy. Select the link and copy it manually."),
                  );
                }}
              >
                Copy
              </Button>
            </div>
          </div>
        ) : null}
      </SettingsCard>

      {pending.length > 0 ? (
        <SettingsCard
          title="Pending invitations"
          description="Awaiting acceptance by the recipient"
        >
          <ul className="divide-y divide-border rounded-lg border border-border">
            {pending.map((inv) => (
              <li key={inv.id} className="flex items-center justify-between gap-3 p-3 text-xs">
                <span className="font-medium text-foreground">{inv.email}</span>
                <span className="flex items-center gap-3">
                  <span className="text-muted-foreground text-[11px]">expires {inv.expiresAt ? new Date(inv.expiresAt).toLocaleDateString("en-IN") : "soon"}</span>
                  {assignable.some((r) => r.id === inv.roleId) ? (
                    <Button variant="outline" size="sm" disabled={invite.isPending} onClick={() => sendInvite(inv.email, inv.roleId)}>
                      New link
                    </Button>
                  ) : null}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={revoke.isPending}
                    onClick={() =>
                      revoke.mutate(
                        { id: inv.id },
                        {
                          onSuccess: () => {
                            toast.success("Invitation revoked");
                            refresh();
                          },
                          onError: (err) => toast.error(errorMessage(err)),
                        },
                      )
                    }
                  >
                    Revoke
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </SettingsCard>
      ) : null}

      <RoleEditor roles={roleList} mine={store?.permissions ?? []} />

      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => !open && setToRemove(null)}
        title={`Remove ${toRemove?.email ?? "member"}?`}
        description="They will lose access to this store's admin immediately."
        confirmLabel="Remove"
        cancelLabel="Keep member"
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          const target = toRemove;
          setToRemove(null);
          if (!target) return;
          remove.mutate(
            { id: target.id },
            {
              onSuccess: () => {
                toast.success("Member removed");
                refresh();
              },
              onError: (err) => toast.error(errorMessage(err)),
            },
          );
        }}
      />
    </SettingsPageFrame>
  );
}
