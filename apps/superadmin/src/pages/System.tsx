import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { RefreshCw, RotateCcw } from "lucide-react";
import { Button, InfoTip, PageContainer, PageHeader, StatusBadge, toast } from "@bs/ui";
import { PageState } from "../components/page-state.tsx";
import { Panel, StaticTable } from "../components/parts.tsx";
import { client } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { count, fmtDateTime, plural, words } from "../lib/format.ts";
import { gatewayName } from "../lib/labels.tsx";
import { useResetPreview } from "./DangerZone.tsx";

/** Health of the background work: queues, failed jobs, failed webhooks, and where backups stand. */
export function System() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showIdle, setShowIdle] = useState(false);
  const query = useQuery({ queryKey: ["platform", "system-data"], queryFn: () => client.system.data(), refetchInterval: 15_000 });
  const backups = useQuery({ queryKey: ["platform", "backups"], queryFn: () => client.backups.overview(), refetchInterval: 60_000 });
  const reset = useResetPreview();

  async function retry(id: string, run: () => Promise<unknown>, done: string) {
    setBusyId(id);
    try {
      await run();
      toast.success(done);
      void query.refetch();
    } catch (err) {
      toast.error(messageOf(err, "Could not run it again"));
    } finally {
      setBusyId(null);
    }
  }
  const retryButton = (id: string, run: () => Promise<unknown>, done: string, what: string) => (
    <Button size="sm" variant="outline" className="bg-card" disabled={busyId === id} onClick={() => void retry(id, run, done)} aria-label={`Run ${what} again`}>
      <RotateCcw aria-hidden /> Run again
    </Button>
  );

  const b = backups.data;
  const backup = !b
    ? (["neutral", backups.error ? "Could not load" : "Checking"] as const)
    : b.monitoring === "never_ran"
      ? (["warning", "No report yet"] as const)
      : b.latest.some((l) => !l.ok)
        ? (["destructive", "Needs attention"] as const)
        : (["success", "All checks passing"] as const);

  return (
    <PageState query={query} what="the system status">
      {(data) => {
        const working = data.queues.filter((q) => q.failed > 0 || q.depth > 0 || q.active > 0).sort((x, y) => y.failed - x.failed || y.depth - x.depth);
        const idle = data.queues.filter((q) => !working.includes(q)).sort((x, y) => x.queue.localeCompare(y.queue));
        const w = data.webhookSummary;
        return (
          <PageContainer size="full">
            <PageHeader
              title="Health & queues"
              description="Work the platform does in the background, and anything that failed. Updates every 15 seconds."
              aside={
                <Button size="sm" variant="outline" className="bg-card" onClick={() => void query.refetch()} disabled={query.isFetching}>
                  <RefreshCw aria-hidden /> Refresh
                </Button>
              }
            />

            <Panel
              title="Backups"
              action={
                <Link to="/backups" className="inline-flex min-h-8 items-center text-sm font-medium text-primary hover:underline">
                  Open backups
                </Link>
              }
            >
              <StatusBadge tone={backup[0]} label={backup[1]} className="normal-case" />
            </Panel>

            <section className="grid gap-2">
              <h2 className="text-sm font-semibold text-foreground">Failed jobs</h2>
              <StaticTable
                rows={data.failedJobs}
                getRowId={(j) => j.id}
                empty={{ title: "No failed jobs", description: "Emails, invoices and other background work are running normally." }}
                columns={[
                  { id: "name", header: "Job", cell: (j) => <span className="font-medium text-foreground">{words(j.name)}</span> },
                  { id: "tries", header: "Tries", cell: (j) => j.retryCount + 1 },
                  { id: "created", header: "Created", cell: (j) => fmtDateTime(j.createdOn) },
                  { id: "id", header: "ID", cell: (j) => <span className="font-mono text-xs text-muted-foreground">{j.id.slice(0, 8)}</span> },
                ]}
                rowActions={(j) => retryButton(j.id, () => client.system.retryJob({ jobId: j.id }), "The job will run again shortly", words(j.name))}
                card={(j) => ({ title: words(j.name), lines: [`${plural(j.retryCount + 1, "try", "tries")} · ${fmtDateTime(j.createdOn)}`] })}
              />
            </section>

            <section className="grid gap-2">
              <h2 className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-foreground">
                Failed webhooks
                <InfoTip>Messages from payment gateways and couriers that could not be processed.</InfoTip>
                <span className="text-xs font-normal text-muted-foreground">
                  {count(w.processed)} processed, {count(w.received + w.processing)} waiting, {count(w.failed)} failed
                </span>
              </h2>
              <StaticTable
                rows={data.failedWebhooks}
                getRowId={(x) => x.id}
                empty={{ title: "No failed webhooks" }}
                columns={[
                  { id: "provider", header: "From", cell: (x) => <span className="font-medium text-foreground">{gatewayName(x.provider)}</span> },
                  { id: "error", header: "What went wrong", cell: (x) => <span className="line-clamp-2 max-w-md break-words">{x.error || "No reason was recorded"}</span> },
                  { id: "attempts", header: "Tries", cell: (x) => x.attempts },
                  { id: "received", header: "Received", cell: (x) => fmtDateTime(x.receivedAt) },
                ]}
                rowActions={(x) => retryButton(x.id, () => client.system.retryWebhook({ webhookId: x.id }), "The webhook will be processed again", `the ${gatewayName(x.provider)} webhook`)}
                card={(x) => ({ title: gatewayName(x.provider), lines: [x.error || "No reason was recorded", `${plural(x.attempts, "try", "tries")} · ${fmtDateTime(x.receivedAt)}`] })}
              />
            </section>

            <section className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">Queues</h2>
                {idle.length > 0 ? (
                  <Button size="sm" variant="ghost" onClick={() => setShowIdle((v) => !v)} aria-pressed={showIdle}>
                    {showIdle ? "Hide quiet queues" : `Show ${plural(idle.length, "quiet queue")}`}
                  </Button>
                ) : null}
              </div>
              <StaticTable
                rows={showIdle ? [...working, ...idle] : working}
                getRowId={(q) => q.queue}
                empty={{ title: "Nothing waiting", description: "Every queue is empty and nothing has failed." }}
                columns={[
                  { id: "queue", header: "Queue", cell: (q) => <span className="font-medium text-foreground">{words(q.queue)}</span> },
                  { id: "waiting", header: "Waiting", cell: (q) => count(q.depth) },
                  { id: "running", header: "Running", cell: (q) => count(q.active) },
                  { id: "done", header: "Done", cell: (q) => count(q.completed) },
                  { id: "failed", header: "Failed", cell: (q) => (q.failed > 0 ? <StatusBadge tone="destructive" label={count(q.failed)} /> : "0") },
                ]}
                card={(q) => ({ title: words(q.queue), badge: q.failed > 0 ? <StatusBadge tone="destructive" label={`${count(q.failed)} failed`} className="normal-case" /> : undefined, lines: [`${count(q.depth)} waiting, ${count(q.active)} running, ${count(q.completed)} done`] })}
              />
            </section>

            {/* Only while the server switch is on, so nobody meets a "delete everything" button in daily work. */}
            {reset.data?.enabled ? (
              <Link to="/system/danger" className="text-sm font-medium text-destructive hover:underline">
                Danger zone
              </Link>
            ) : null}
          </PageContainer>
        );
      }}
    </PageState>
  );
}
