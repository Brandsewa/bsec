import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Button, Checkbox, ConfirmDialog, Field, SimpleSelect, toast } from "@bs/ui";
import { SettingsCard } from "../settings/settings-page.tsx";
import { orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { SYSTEM_STORE_ROLES } from "@bs/auth/permissions";
import { canToggle, clearAll, includedBy, PERMISSION_GROUPS, selectAll } from "../../lib/permission-catalog.ts";
import { roleDescription, roleDisplayName } from "../../lib/access-summary.ts";

export interface EditableRole {
  id: string;
  name: string;
  permissions: string[];
  memberCount: number;
  editable: boolean;
}

/** Choose a role, tick what it may do, save (ADR-058). `mine` is what the signed-in person holds. */
export function RoleEditor({ roles, mine }: { roles: readonly EditableRole[]; mine: readonly string[] }) {
  const [roleId, setRoleId] = useState("");
  const role = roles.find((r) => r.id === roleId) ?? roles.find((r) => r.editable) ?? roles[0];
  if (!role) return null;
  return (
    <SettingsCard title="Roles and permissions" description="Choose a role, then tick what people in it may do. Changes apply on their next click.">
      <div className="grid gap-3">
        <Field id="editRole" label="Role">
          <SimpleSelect
            id="editRole"
            value={role.id}
            options={roles.map((r) => ({ value: r.id, label: `${roleDisplayName(r.name)} (${r.memberCount})` }))}
            onChange={setRoleId}
          />
        </Field>
        <p className="text-xs text-muted-foreground">{roleDescription(role.name)}</p>
        {/* Remounts when the role or its saved permissions change, so ticks never carry over between roles. */}
        <PermissionForm key={`${role.id}:${role.permissions.toSorted().join(",")}`} role={role} mine={new Set(mine)} />
      </div>
    </SettingsCard>
  );
}

function PermissionForm({ role, mine }: { role: EditableRole; mine: ReadonlySet<string> }) {
  const queryClient = useQueryClient();
  const update = useMutation(orpc.admin.memberships.updateRole.mutationOptions());
  const reset = useMutation(orpc.admin.memberships.resetRole.mutationOptions());
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(role.permissions));
  const [confirmReset, setConfirmReset] = useState(false);
  const locked = !role.editable || update.isPending || reset.isPending;
  const dirty = selected.size !== role.permissions.length || role.permissions.some((p) => !selected.has(p));

  const done = (message: string) => ({
    onSuccess: () => {
      toast.success(message);
      void queryClient.invalidateQueries({ queryKey: orpc.admin.memberships.key() });
    },
    onError: (err: unknown) => {
      toast.error(errorMessage(err));
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    update.mutate({ id: role.id, permissions: [...selected] }, done("Role saved"));
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      {role.editable ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => setSelected(selectAll(role.name, selected, mine))}>
            Select all except finance
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => setSelected(clearAll(role.name, selected, mine))}>
            Clear all
          </Button>
          {role.name in SYSTEM_STORE_ROLES ? (
            <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => setConfirmReset(true)}>
              Reset to default
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">You cannot change this role.</p>
      )}
      {PERMISSION_GROUPS.map((group) => (
        <fieldset key={group.id} className="grid gap-2 rounded-lg border border-border p-3">
          <legend className="px-1 text-xs font-semibold text-foreground">{group.label}</legend>
          {role.editable && group.id !== "finance" ? (
            <div className="flex gap-3">
              <Button type="button" variant="link" size="sm" disabled={locked} aria-label={`Select all in ${group.label}`} onClick={() => setSelected(selectAll(role.name, selected, mine, group.items))}>
                Select all
              </Button>
              <Button type="button" variant="link" size="sm" disabled={locked} aria-label={`Clear ${group.label}`} onClick={() => setSelected(clearAll(role.name, selected, mine, group.items))}>
                Clear
              </Button>
            </div>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2">
            {group.items.map((item) => {
              const parent = includedBy(item.id, selected);
              return (
                <label key={item.id} className="flex items-start gap-2 text-xs text-foreground">
                  <Checkbox
                    checked={selected.has(item.id) || Boolean(parent)}
                    disabled={locked || Boolean(parent) || !canToggle(role.name, item.id, mine)}
                    onCheckedChange={(on) => {
                      const next = new Set(selected);
                      if (on) next.add(item.id);
                      else next.delete(item.id);
                      setSelected(next);
                    }}
                  />
                  <span>
                    {item.label}
                    {item.sensitive ? <span className="ml-1 text-muted-foreground">(sensitive)</span> : null}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      {role.editable ? (
        <div>
          <Button type="submit" disabled={locked || !dirty}>
            {update.isPending ? "Saving…" : "Save role"}
          </Button>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title={`Reset ${roleDisplayName(role.name)} to default?`}
        description="Your changes to this role will be replaced by the standard permissions."
        confirmLabel="Reset"
        cancelLabel="Keep changes"
        onConfirm={() => {
          setConfirmReset(false);
          reset.mutate({ id: role.id }, done("Role reset"));
        }}
      />
    </form>
  );
}
