import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserCheck, UserPlus, UserX } from "lucide-react";
import { Button, ConfirmDialog, CopyableId, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, PageContainer, PageHeader, SimpleSelect, StatusBadge, toast } from "@bs/ui";
import type { PlatformStaffMember } from "@bs/contracts";
import { PageState } from "../components/page-state.tsx";
import { Panel, StaticTable } from "../components/parts.tsx";
import { RowMenu } from "../components/row-menu.tsx";
import { SearchBox } from "../components/search-box.tsx";
import { SettingRow } from "../components/setting-row.tsx";
import { client, orpc } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { fmtDateTime } from "../lib/format.ts";
import { ROLE_LABEL } from "../lib/labels.tsx";
import { useCreateIntent, useSearchText } from "../lib/url-intents.ts";
import { useHasRole, useStaff } from "../lib/user-context.tsx";

type Role = "platform_owner" | "platform_admin" | "platform_support";
const ROLES: { value: Role; what: string }[] = [
  { value: "platform_owner", what: "everything, including money and security" },
  { value: "platform_admin", what: "stores, plans and settings" },
  { value: "platform_support", what: "looks, and opens support sessions" },
];
const roleName = (role: string) => ROLE_LABEL[role as Role] ?? role;

const twoFactor = (s: PlatformStaffMember) => <StatusBadge tone={s.twoFactorEnabled ? "success" : "warning"} label={s.twoFactorEnabled ? "Set up" : "Not set up"} className="normal-case" />;
const state = (s: PlatformStaffMember) => <StatusBadge tone={s.isActive ? "success" : "neutral"} label={s.isActive ? "Active" : "Deactivated"} />;

export function Staff() {
  const me = useStaff();
  const isOwner = useHasRole("platform_owner");
  const isAdmin = useHasRole("platform_admin");
  const queryClient = useQueryClient();
  const [search, setSearch] = useSearchText();
  const [inviting, setInviting] = useState(false);
  const [leaving, setLeaving] = useState<PlatformStaffMember | null>(null);
  const [roleFor, setRoleFor] = useState<{ who: PlatformStaffMember; role: Role } | null>(null);
  const [mfa, setMfa] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const staff = useQuery({ queryKey: ["platform", "staff"], queryFn: () => client.staff.list() });
  const settings = useQuery(orpc.settings.get.queryOptions());
  useCreateIntent(isAdmin, () => setInviting(true));

  const saveMfa = useMutation({
    mutationFn: (requireStaffMfa: boolean) => client.settings.update({ requireStaffMfa }),
    onSuccess: async (res) => {
      setMfa(null);
      toast.success(res.requireStaffMfa ? "A code is now needed at every sign-in" : "The code is now optional");
      await queryClient.invalidateQueries({ queryKey: orpc.settings.get.key() });
    },
    onError: (err) => toast.error(messageOf(err, "Could not change the setting")),
  });

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      void staff.refetch();
      setLeaving(null);
      setRoleFor(null);
    } catch (err) {
      toast.error(messageOf(err, "Could not save the change"));
    } finally {
      setBusy(false);
    }
  }

  const required = settings.data?.requireStaffMfa ?? null;
  return (
    <PageState query={staff} what="the staff list">
      {(list) => {
        const q = search.trim().toLowerCase();
        const shown = list.filter((s) => !q || `${s.name ?? ""} ${s.email}`.toLowerCase().includes(q));
        const missing = list.filter((s) => s.isActive && !s.twoFactorEnabled).length;
        return (
          <PageContainer size="full">
            <PageHeader
              title="Staff"
              description="People who can sign in to Super Admin."
              aside={
                isAdmin ? (
                  <Button size="sm" onClick={() => setInviting(true)}>
                    <UserPlus aria-hidden /> Invite staff
                  </Button>
                ) : null
              }
            />
            <Panel title="Sign-in security">
              <SettingRow
                title={
                  <>
                    Two-factor sign-in {required === null ? null : <StatusBadge tone={required ? "success" : "warning"} label={required ? "Required" : "Optional"} />}
                  </>
                }
                hint={`${required ? "Everyone enters a code from their phone at every sign-in." : "Email and password are enough to sign in. A code from a phone is safer."}${missing > 0 ? ` ${missing} of the active staff ${missing === 1 ? "has" : "have"} not set it up.` : ""}${settings.data?.explicit && settings.data.updatedAt ? ` Changed ${fmtDateTime(settings.data.updatedAt)}${settings.data.updatedByEmail ? ` by ${settings.data.updatedByEmail}` : ""}.` : ""}`}
              >
                {isOwner && required !== null ? (
                  <Button size="sm" variant="outline" className="bg-card" onClick={() => setMfa(!required)}>
                    {required ? "Make optional" : "Require for everyone"}
                  </Button>
                ) : null}
              </SettingRow>
            </Panel>
            <SearchBox value={search} onChange={setSearch} label="Search staff" placeholder="Name or email" />
            <StaticTable
              rows={shown}
              getRowId={(s) => s.userId}
              empty={{ title: "Nobody matches", description: "Try another name or email." }}
              columns={[
                {
                  id: "person",
                  header: "Person",
                  cell: (s) => (
                    <div>
                      <span className="font-medium text-foreground">{s.name || s.email}</span>
                      {s.userId === me.id ? <span className="text-muted-foreground"> (you)</span> : null}
                      {s.name ? <div className="text-xs text-muted-foreground">{s.email}</div> : null}
                    </div>
                  ),
                },
                { id: "role", header: "Role", cell: (s) => roleName(s.role) },
                { id: "mfa", header: "Two-factor", cell: twoFactor },
                { id: "last", header: "Last sign-in", cell: (s) => (s.lastSignInAt ? fmtDateTime(s.lastSignInAt) : "–") },
                { id: "status", header: "Status", cell: state },
              ]}
              rowActions={(s) =>
                s.userId === me.id ? null : (
                  <RowMenu
                    label={s.name || s.email}
                    actions={[
                      isOwner && s.isActive && { label: "Change role", icon: UserCheck, onSelect: () => setRoleFor({ who: s, role: s.role as Role }) },
                      isOwner && !s.isActive && { label: "Reactivate", icon: UserCheck, disabled: busy, onSelect: () => void run(() => client.staff.reactivate({ userId: s.userId }), `${s.email} can sign in again`) },
                      isAdmin && s.isActive && { label: "Deactivate", icon: UserX, destructive: true, separated: isOwner, onSelect: () => setLeaving(s) },
                    ]}
                  />
                )
              }
              card={(s) => ({ title: s.name || s.email, badge: state(s), lines: [s.name ? s.email : null, roleName(s.role), `Two-factor ${s.twoFactorEnabled ? "set up" : "not set up"}`] })}
            />

            <ConfirmDialog
              open={leaving !== null}
              onOpenChange={(o) => !o && setLeaving(null)}
              title={`Deactivate ${leaving?.name || leaving?.email || "this person"}?`}
              description="They are signed out everywhere at once and can no longer sign in to Super Admin."
              confirmLabel="Deactivate"
              destructive
              pending={busy}
              onConfirm={() => leaving && void run(() => client.staff.deactivate({ userId: leaving.userId }), `${leaving.email} was deactivated and signed out`)}
            />
            <ConfirmDialog
              open={roleFor !== null}
              onOpenChange={(o) => !o && setRoleFor(null)}
              title={`Change the role of ${roleFor?.who.name || roleFor?.who.email || ""}`}
              description="The new role applies at once."
              confirmLabel="Change role"
              pending={busy}
              confirmDisabled={roleFor?.role === roleFor?.who.role}
              onConfirm={() => roleFor && void run(() => client.staff.updateRole({ userId: roleFor.who.userId, role: roleFor.role }), "Role changed")}
            >
              {roleFor ? <RoleSelect value={roleFor.role} onChange={(role) => setRoleFor({ ...roleFor, role })} owner /> : null}
            </ConfirmDialog>
            <ConfirmDialog
              open={mfa !== null}
              onOpenChange={(o) => !o && setMfa(null)}
              title={mfa ? "Require two-factor for everyone?" : "Make two-factor optional?"}
              description={
                mfa
                  ? `Everyone is asked for a code at their next sign-in, and sets it up then if they have not. ${missing > 0 ? "Set up your own first, on My account. " : ""}People signed in without a code have to sign in again.`
                  : "Staff can then sign in with email and password alone. This makes Super Admin easier to break into."
              }
              confirmLabel={mfa ? "Require it" : "Make optional"}
              destructive={mfa === false}
              pending={saveMfa.isPending}
              onConfirm={() => mfa !== null && saveMfa.mutate(mfa)}
            />
            {inviting ? <InviteDialog isOwner={isOwner} onClose={() => setInviting(false)} onInvited={() => void staff.refetch()} /> : null}
          </PageContainer>
        );
      }}
    </PageState>
  );
}

function RoleSelect({ value, onChange, owner }: { value: Role; onChange: (role: Role) => void; owner: boolean }) {
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium">Role</span>
      <SimpleSelect ariaLabel="Role" value={value} onChange={(v) => onChange(v as Role)} options={ROLES.filter((r) => owner || r.value !== "platform_owner").map((r) => ({ value: r.value, label: `${roleName(r.value)}: ${r.what}` }))} />
    </div>
  );
}

function InviteDialog({ isOwner, onClose, onInvited }: { isOwner: boolean; onClose: () => void; onInvited: () => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("platform_support");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ email: string; url: string } | null>(null);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await client.staff.invite({ email: email.trim().toLowerCase(), role });
      setMade({ email: res.email, url: res.inviteUrl });
      onInvited();
    } catch (err) {
      toast.error(messageOf(err, "Could not make the invitation"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{made ? "Invitation ready" : "Invite staff"}</DialogTitle>
          <DialogDescription>{made ? `Send this link to ${made.email} yourself. No email is sent.` : "You get a link to send to the person. It works once, for 7 days."}</DialogDescription>
        </DialogHeader>
        {made ? (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="invite-url">Invitation link</Label>
              <div className="flex items-center gap-2">
                <Input id="invite-url" readOnly value={made.url} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
                <CopyableId value={made.url} label="Copy link" iconOnly />
              </div>
              <p className="text-xs text-muted-foreground">Shown only once. If it is lost, invite the person again.</p>
            </div>
            <DialogFooter>
              <Button size="sm" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={(e) => void invite(e)} className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="invite-email">Email</Label>
              <Input id="invite-email" type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <RoleSelect value={role} onChange={setRole} owner={isOwner} />
            <DialogFooter>
              <Button size="sm" type="button" variant="outline" className="bg-card" onClick={onClose}>
                Cancel
              </Button>
              <Button size="sm" type="submit" disabled={busy}>
                {busy ? "Making the link…" : "Make invitation link"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
