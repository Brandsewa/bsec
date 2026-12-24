import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { PageContainer, PageHeader, StatusBadge, type StatusTone } from "@bs/ui";
import { PageState } from "../../components/page-state.tsx";
import { StaticTable } from "../../components/parts.tsx";
import { client } from "../../lib/orpc.ts";
import { count, fmtBytes, plural } from "../../lib/format.ts";

interface Row {
  id: string;
  name: string;
  what: string;
  tone: StatusTone;
  state: string;
  detail: string;
  to: string;
}

const CHANNEL: Record<"active" | "not_configured" | "not_enrolled" | "failing", [StatusTone, string]> = {
  active: ["success", "Working"],
  failing: ["destructive", "Failing"],
  not_configured: ["neutral", "Not set up"],
  not_enrolled: ["neutral", "Not set up"],
};

/** Every outside service the platform uses, with its real state. A row opens its settings. */
export function IntegrationsHub() {
  const navigate = useNavigate();
  const overview = useQuery({ queryKey: ["platform", "integrations", "overview"], queryFn: () => client.integrations.overview() });
  const auth = useQuery({ queryKey: ["platform", "integrations", "auth"], queryFn: () => client.integrations.authOverview() });

  return (
    <PageState query={overview} what="the integrations">
      {({ channels, storage, payments }) => {
        const channel = (id: "email" | "sms" | "whatsapp", name: string, what: string): Row => {
          const c = channels[id];
          const [tone, state] = CHANNEL[c.status];
          return { id, name, what, tone, state, detail: c.sent7d + c.failed7d > 0 ? `${count(c.sent7d)} sent, ${count(c.failed7d)} failed in 7 days` : "Nothing sent in 7 days", to: `/integrations/notifications/${id}` };
        };
        const google = auth.data?.google.enabled;
        const rows: Row[] = [
          ...payments.providers.map(
            (p): Row => ({
              id: `pay-${p.provider}`,
              name: p.name,
              what: "Payment gateway for stores",
              tone: p.enabled ? "success" : "neutral",
              state: p.enabled ? (p.liveAllowed ? "On, live allowed" : "On, test only") : "Off",
              detail: `${plural(p.connectedStores, "store")} connected, ${count(p.activeStores)} using it`,
              to: "/integrations/payments",
            }),
          ),
          channel("email", "Email", "Order, sign-in and billing emails"),
          channel("sms", "SMS", "Text messages"),
          channel("whatsapp", "WhatsApp", "WhatsApp messages"),
          {
            id: "storage",
            name: "File storage",
            what: "Product images and files",
            // Without a connection saved here, files go to the storage set on the server.
            tone: storage.activeConnections > 0 ? "success" : storage.totalFiles > 0 ? "neutral" : "warning",
            state: storage.activeConnections > 0 ? "Working" : storage.totalFiles > 0 ? "Server default" : "Not set up",
            detail: `${count(storage.totalFiles)} files, ${fmtBytes(storage.totalBytes)}`,
            to: "/integrations/storage",
          },
          {
            id: "google",
            name: "Google sign-in",
            what: "For staff, owners and shoppers",
            tone: google ? "success" : "neutral",
            state: google === undefined ? (auth.error ? "Could not check" : "Checking…") : google ? "On" : "Off",
            detail: "Email and password always work",
            to: "/integrations/auth",
          },
        ];
        const badge = (r: Row) => <StatusBadge tone={r.tone} label={r.state} className="normal-case" />;
        return (
          <PageContainer size="full">
            <PageHeader title="Integrations" description="Outside services the platform uses. How stores pay us is under Accounts & billing." />
            <StaticTable
              rows={rows}
              getRowId={(r) => r.id}
              onOpen={(r) => void navigate({ to: r.to } as never)}
              empty={{ title: "No integrations" }}
              columns={[
                {
                  id: "name",
                  header: "Service",
                  cell: (r) => (
                    <div>
                      <div className="font-medium text-foreground">{r.name}</div>
                      <div className="text-xs text-muted-foreground">{r.what}</div>
                    </div>
                  ),
                },
                { id: "state", header: "Status", cell: badge },
                { id: "detail", header: "Use", cell: (r) => r.detail },
              ]}
              card={(r) => ({ title: r.name, badge: badge(r), lines: [r.what, r.detail] })}
            />
          </PageContainer>
        );
      }}
    </PageState>
  );
}
