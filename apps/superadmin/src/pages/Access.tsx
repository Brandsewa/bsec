import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  PageContainer,
  PageHeader,
  Pagination,
  SharedDataTable,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SimpleSelect,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
  type SharedColumn,
} from "@bs/ui";
import { client } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { useHasRole, useStaff } from "../lib/user-context.tsx";

type People = Awaited<ReturnType<typeof client.access.people>>["rows"][number];
type Agent = Awaited<ReturnType<typeof client.access.agents>>["rows"][number];
type SecurityEvent = Awaited<ReturnType<typeof client.access.events>>["rows"][number];
type PeopleFilter = "all" | "platform" | "store" | "suspended";

const EVENT_LABELS: Record<string, string> = {
  sign_in: "Signed in",
  password_changed: "Password changed",
  password_reset: "Password reset",
  email_changed: "E-mail changed",
  mfa_enabled: "Authenticator turned on",
  mfa_disabled: "Authenticator turned off",
  backup_codes_regenerated: "New backup codes",
  session_revoked: "A device signed out",
  other_sessions_revoked: "Other devices signed out",
  account_suspended: "Account suspended",
  account_restored: "Account restored",
};
const eventLabel = (t: string) => EVENT_LABELS[t] ?? t.replace(/_/g, " ");
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "Never");

/** Paging state shared by the three lists; a new filter goes back to the first page. */
function usePaging(filterKey: string) {
  const [state, setState] = useState({ key: filterKey, page: 1, pageSize: 25 });
  const page = state.key === filterKey ? state.page : 1;
  return {
    page,
    pageSize: state.pageSize,
    setPage: (next: number) => setState({ key: filterKey, page: next, pageSize: state.pageSize }),
    setPageSize: (next: number) => setState({ key: filterKey, page: 1, pageSize: next }),
  };
}

export function Access() {
  const overview = useQuery({ queryKey: ["platform", "access", "overview"], queryFn: () => client.access.overview() });
  const [person, setPerson] = useState<string | null>(null);
  const o = overview.data;
  const stats: [string, number | undefined][] = [
    ["People", o?.people],
    ["Live sessions", o?.liveSessions],
    ["Connected AI apps", o?.activeAgents],
    ["Suspended", o?.suspended],
    ["Locked out now", o?.lockedOut],
  ];
  return (
    <PageContainer size="full">
      <PageHeader title="Access" description="Who can sign in, on which devices, which AI apps are connected, and what changed. Shopper accounts stay with each store." />
      <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-(--radius-card) border border-border-soft bg-card p-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-xl font-semibold text-foreground">{value ?? "–"}</dd>
          </div>
        ))}
      </dl>
      <Tabs defaultValue="people" className="flex w-full flex-col">
        <TabsList className="mb-3 self-start">
          <TabsTrigger value="people">People</TabsTrigger>
          <TabsTrigger value="agents">AI apps</TabsTrigger>
          <TabsTrigger value="events">Security events</TabsTrigger>
        </TabsList>
        <TabsContent value="people">
          <PeopleTab onOpen={setPerson} />
        </TabsContent>
        <TabsContent value="agents">
          <AgentsTab onOpen={setPerson} />
        </TabsContent>
        <TabsContent value="events">
          <EventsTab onOpen={setPerson} />
        </TabsContent>
      </Tabs>
      <PersonSheet userId={person} onClose={() => setPerson(null)} />
    </PageContainer>
  );
}

function PeopleTab({ onOpen }: { onOpen: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PeopleFilter>("all");
  const paging = usePaging(`${query}|${filter}`);
  const list = useQuery({
    queryKey: ["platform", "access", "people", query, filter, paging.page, paging.pageSize],
    queryFn: () => client.access.people({ query: query.trim() || undefined, filter, page: paging.page - 1, pageSize: paging.pageSize }),
    placeholderData: keepPreviousData,
  });
  const columns: SharedColumn<People>[] = [
    {
      id: "person",
      header: "Person",
      cell: (p) => (
        <button type="button" className="text-left hover:underline" onClick={() => onOpen(p.id)}>
          <span className="block font-medium text-foreground">{p.name || p.email}</span>
          <span className="block text-xs text-muted-foreground">{p.email}</span>
        </button>
      ),
    },
    { id: "role", header: "Type", cell: (p) => [p.platformRole?.replace("platform_", "Platform "), p.stores ? `${p.stores} store${p.stores === 1 ? "" : "s"}` : null].filter(Boolean).join(", ") || "No access" },
    { id: "mfa", header: "Authenticator", cell: (p) => (p.authenticator ? "On" : "Off") },
    { id: "sessions", header: "Sessions", cell: (p) => p.liveSessions },
    { id: "last", header: "Last sign-in", cell: (p) => when(p.lastLoginAt) },
    { id: "status", header: "Status", cell: (p) => (p.suspended ? <span className="font-medium text-destructive">Suspended</span> : "Active") },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Input type="search" aria-label="Search by name or e-mail" placeholder="Search by name or e-mail" className="max-w-xs" value={query} onChange={(e) => setQuery(e.target.value)} />
        <SimpleSelect
          ariaLabel="Show"
          className="w-44"
          value={filter}
          onChange={(v) => setFilter(v as PeopleFilter)}
          options={[
            { value: "all", label: "Everyone" },
            { value: "platform", label: "Platform staff" },
            { value: "store", label: "Store staff" },
            { value: "suspended", label: "Suspended" },
          ]}
        />
      </div>
      <SharedDataTable
        columns={columns}
        rows={list.data?.rows ?? []}
        getRowId={(p) => p.id}
        renderCard={(p) => (
          <Card onClick={() => onOpen(p.id)} title={p.name || p.email} lines={[p.email, `${p.liveSessions} sessions. Last sign-in: ${when(p.lastLoginAt)}`, p.suspended ? "Suspended" : ""]} />
        )}
        isLoading={list.isLoading}
        isFetching={list.isFetching}
        error={list.error ? { message: messageOf(list.error, "Could not load people"), onRetry: () => void list.refetch() } : null}
        empty={<EmptyState title="No one matches" description="Try a different search or filter." />}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data?.total ?? 0} onPageChange={paging.setPage} onPageSizeChange={paging.setPageSize} />
    </div>
  );
}

function useAccessAction<T>(run: (input: T) => Promise<unknown>, done: string, after: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: async () => {
      toast.success(done);
      await qc.invalidateQueries({ queryKey: ["platform", "access"] });
      after();
    },
    onError: (err) => toast.error(messageOf(err, "That did not work")),
  });
}

function AgentsTab({ onOpen }: { onOpen: (id: string) => void }) {
  const paging = usePaging("agents");
  const [target, setTarget] = useState<Agent | null>(null);
  const list = useQuery({
    queryKey: ["platform", "access", "agents", paging.page, paging.pageSize],
    queryFn: () => client.access.agents({ page: paging.page - 1, pageSize: paging.pageSize }),
    placeholderData: keepPreviousData,
  });
  const revoke = useAccessAction((connectionId: string) => client.access.revokeAgent({ connectionId }), "AI app disconnected", () => setTarget(null));
  const columns: SharedColumn<Agent>[] = [
    { id: "app", header: "AI app", cell: (a) => <span className="font-medium text-foreground">{a.app}</span> },
    { id: "store", header: "Store", cell: (a) => a.storeName },
    { id: "owner", header: "Connected by", cell: (a) => <button type="button" className="hover:underline" onClick={() => onOpen(a.userId)}>{a.userEmail}</button> },
    { id: "status", header: "Status", cell: (a) => (a.status === "active" ? "Active" : a.status === "paused" ? "Paused" : "Disconnected") },
    { id: "used", header: "Last used", cell: (a) => when(a.lastUsedAt) },
    { id: "calls", header: "Calls (24 h)", cell: (a) => (a.refused24h ? `${a.calls24h}, ${a.refused24h} refused` : a.calls24h) },
  ];
  return (
    <div className="space-y-3">
      <SharedDataTable
        columns={columns}
        rows={list.data?.rows ?? []}
        getRowId={(a) => a.id}
        renderCard={(a) => (
          <div className="space-y-1">
            <Card onClick={() => onOpen(a.userId)} title={`${a.app} on ${a.storeName}`} lines={[a.userEmail, `${a.status}. Last used: ${when(a.lastUsedAt)}. ${a.calls24h} calls, ${a.refused24h} refused (24 h)`]} />
            {a.status === "revoked" ? null : <Button size="sm" variant="ghost" onClick={() => setTarget(a)}>Disconnect</Button>}
          </div>
        )}
        isLoading={list.isLoading}
        isFetching={list.isFetching}
        error={list.error ? { message: messageOf(list.error, "Could not load AI apps"), onRetry: () => void list.refetch() } : null}
        empty={<EmptyState title="No AI apps connected" description="Stores connect AI apps from their own settings." />}
        rowActions={(a) => (a.status === "revoked" ? null : <Button size="sm" variant="ghost" onClick={() => setTarget(a)}>Disconnect</Button>)}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data?.total ?? 0} onPageChange={paging.setPage} onPageSizeChange={paging.setPageSize} />
      <ConfirmDialog
        open={Boolean(target)}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Disconnect this AI app?"
        description={target ? `${target.app} loses access to ${target.storeName} at once. The store can connect it again.` : ""}
        confirmLabel="Disconnect"
        destructive
        pending={revoke.isPending}
        onConfirm={() => target && revoke.mutate(target.id)}
      />
    </div>
  );
}

function EventsTab({ onOpen }: { onOpen: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const paging = usePaging(`${query}|${type}`);
  const list = useQuery({
    queryKey: ["platform", "access", "events", query, type, paging.page, paging.pageSize],
    queryFn: () => client.access.events({ query: query.trim() || undefined, type: type === "all" ? undefined : type, page: paging.page - 1, pageSize: paging.pageSize }),
    placeholderData: keepPreviousData,
  });
  const columns: SharedColumn<SecurityEvent>[] = [
    { id: "at", header: "When", cell: (e) => when(e.at) },
    { id: "what", header: "What", cell: (e) => <span className="font-medium text-foreground">{eventLabel(e.type)}</span> },
    { id: "who", header: "Who", cell: (e) => <button type="button" className="hover:underline" onClick={() => onOpen(e.userId)}>{e.email}</button> },
    { id: "device", header: "Device", cell: (e) => e.device },
    { id: "ip", header: "Address", cell: (e) => e.ip ?? "–" },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Input type="search" aria-label="Search by e-mail" placeholder="Search by e-mail" className="max-w-xs" value={query} onChange={(e) => setQuery(e.target.value)} />
        <SimpleSelect
          ariaLabel="Event type"
          className="w-56"
          value={type}
          onChange={setType}
          options={[{ value: "all", label: "All events" }, ...Object.entries(EVENT_LABELS).map(([value, label]) => ({ value, label }))]}
        />
      </div>
      <SharedDataTable
        columns={columns}
        rows={list.data?.rows ?? []}
        getRowId={(e) => e.id}
        renderCard={(e) => <Card onClick={() => onOpen(e.userId)} title={eventLabel(e.type)} lines={[e.email, `${when(e.at)}. ${e.device}${e.ip ? `, ${e.ip}` : ""}`]} />}
        isLoading={list.isLoading}
        isFetching={list.isFetching}
        error={list.error ? { message: messageOf(list.error, "Could not load events"), onRetry: () => void list.refetch() } : null}
        empty={<EmptyState title="No events" description="Sign-ins and security changes show here." />}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data?.total ?? 0} onPageChange={paging.setPage} onPageSizeChange={paging.setPageSize} />
    </div>
  );
}

type Pending =
  | { kind: "signOut" }
  | { kind: "suspend" }
  | { kind: "restore" }
  | { kind: "reset"; authenticator: "store" | "platform" }
  | { kind: "agent"; id: string; app: string };

function PersonSheet({ userId, onClose }: { userId: string | null; onClose: () => void }) {
  const me = useStaff();
  const isOwner = useHasRole("platform_owner");
  const detail = useQuery({
    queryKey: ["platform", "access", "person", userId],
    queryFn: () => client.access.person({ userId: userId ?? "" }),
    enabled: Boolean(userId),
  });
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState("");
  const close = () => {
    setPending(null);
    setReason("");
  };
  const action = useAccessAction(
    async (p: Pending) => {
      const id = userId ?? "";
      if (p.kind === "signOut") return client.access.signOut({ userId: id });
      if (p.kind === "suspend") return client.access.suspend({ userId: id, reason: reason.trim() });
      if (p.kind === "restore") return client.access.restore({ userId: id });
      if (p.kind === "reset") return client.access.resetAuthenticator({ userId: id, kind: p.authenticator });
      return client.access.revokeAgent({ connectionId: p.id });
    },
    "Done",
    close,
  );
  const p = detail.data;
  // The server enforces both rules; hiding the buttons only avoids offering what would be refused.
  const canAct = p ? p.id !== me.id && (!p.platformRole || isOwner) : false;

  const copy: Record<Pending["kind"], { title: string; description: string; confirm: string }> = {
    signOut: { title: "Sign out everywhere?", description: "Every device is signed out and must sign in again.", confirm: "Sign out" },
    suspend: { title: "Suspend this account?", description: "They are signed out, cannot sign in by any method, and their AI apps are disconnected.", confirm: "Suspend" },
    restore: { title: "Restore this account?", description: "They can sign in again. Disconnected AI apps stay disconnected.", confirm: "Restore" },
    reset: { title: "Reset the authenticator?", description: "Only after you have checked who is asking. They are signed out and set it up again after signing in with their password.", confirm: "Reset" },
    agent: { title: "Disconnect this AI app?", description: "It loses access at once.", confirm: "Disconnect" },
  };

  return (
    <Sheet open={Boolean(userId)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{p ? p.name || p.email : "Person"}</SheetTitle>
          <SheetDescription>{p ? `${p.email}. Joined ${when(p.createdAt)}.` : detail.error ? messageOf(detail.error, "Could not load this person") : "Loading…"}</SheetDescription>
        </SheetHeader>
        {p ? (
          <div className="space-y-5 px-4 pb-6 text-sm">
            {p.suspendedAt ? (
              <p role="status" className="rounded-md bg-destructive/10 p-3 text-destructive">
                Suspended {when(p.suspendedAt)}: {p.suspendedReason}
              </p>
            ) : null}
            {canAct ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setPending({ kind: "signOut" })}>Sign out everywhere</Button>
                {p.storeAuthenticator ? <Button size="sm" variant="outline" onClick={() => setPending({ kind: "reset", authenticator: "store" })}>Reset store authenticator</Button> : null}
                {p.platformAuthenticator ? <Button size="sm" variant="outline" onClick={() => setPending({ kind: "reset", authenticator: "platform" })}>Reset platform authenticator</Button> : null}
                {p.suspendedAt ? (
                  <Button size="sm" onClick={() => setPending({ kind: "restore" })}>Restore account</Button>
                ) : (
                  <Button size="sm" variant="destructive" onClick={() => setPending({ kind: "suspend" })}>Suspend account</Button>
                )}
              </div>
            ) : (
              <p className="text-muted-foreground">{p.id === me.id ? "Manage your own sign-in under My account." : "Only a platform owner can change platform staff."}</p>
            )}

            <Block title="Access">
              {p.platformRole ? <li>{p.platformRole.replace("platform_", "Platform ")}</li> : null}
              {p.stores.map((s) => <li key={s.id}>{s.name}: {s.role.replace(/_/g, " ")}{s.status === "active" ? "" : ` (${s.status})`}</li>)}
              {!p.platformRole && !p.stores.length ? <li className="text-muted-foreground">No access to any store.</li> : null}
            </Block>
            <Block title="Signed-in devices">
              {p.sessions.map((s) => <li key={s.id}>{s.device}{s.ip ? `, ${s.ip}` : ""}. Signed in {when(s.signedInAt)}.</li>)}
              {!p.sessions.length ? <li className="text-muted-foreground">Not signed in anywhere.</li> : null}
            </Block>
            <Block title="AI apps">
              {p.agents.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2">
                  <span>{a.app} on {a.storeName}{a.status === "revoked" ? " (disconnected)" : ""}</span>
                  {a.status !== "revoked" ? <Button size="sm" variant="ghost" onClick={() => setPending({ kind: "agent", id: a.id, app: a.app })}>Disconnect</Button> : null}
                </li>
              ))}
              {!p.agents.length ? <li className="text-muted-foreground">None.</li> : null}
            </Block>
            <Block title="Recent security events">
              {p.events.map((e) => <li key={e.id}>{when(e.at)}: {eventLabel(e.type)}{e.ip ? ` from ${e.ip}` : ""}</li>)}
              {!p.events.length ? <li className="text-muted-foreground">Nothing recorded.</li> : null}
            </Block>
          </div>
        ) : null}
        <ConfirmDialog
          open={Boolean(pending)}
          onOpenChange={(open) => !open && close()}
          title={pending ? copy[pending.kind].title : ""}
          description={pending ? copy[pending.kind].description : ""}
          confirmLabel={pending ? copy[pending.kind].confirm : ""}
          destructive={pending?.kind !== "restore"}
          pending={action.isPending}
          confirmDisabled={pending?.kind === "suspend" && reason.trim().length < 3}
          onConfirm={() => pending && action.mutate(pending)}
        >
          {pending?.kind === "suspend" ? (
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Reason (recorded in the audit log)</span>
              <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
            </label>
          ) : null}
        </ConfirmDialog>
      </SheetContent>
    </Sheet>
  );
}

function Card({ title, lines, onClick }: { title: string; lines: string[]; onClick: () => void }) {
  return (
    <button type="button" className="w-full rounded-(--radius-card) border border-border-soft bg-card p-3 text-left" onClick={onClick}>
      <span className="block font-medium text-foreground">{title}</span>
      {lines.filter(Boolean).map((line) => <span key={line} className="block text-xs break-words text-muted-foreground">{line}</span>)}
    </button>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 font-semibold text-foreground">{title}</h3>
      <ul className="space-y-1">{children}</ul>
    </section>
  );
}
