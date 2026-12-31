import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, PauseCircle, XCircle } from "lucide-react";
import { ConfirmDialog, Label, PageContainer, PageHeader, PageSkeleton, ScrollTabs, Textarea, toast } from "@bs/ui";
import { LoadError } from "../components/page-state.tsx";
import { StaticTable } from "../components/parts.tsx";
import { RowMenu } from "../components/row-menu.tsx";
import { client } from "../lib/orpc.ts";
import { fmtDate } from "../lib/format.ts";
import { messageOf } from "../lib/errors.ts";
import { useHasRole } from "../lib/user-context.tsx";

type Status = "pending" | "approved" | "rejected" | "suspended";
type Seller = Awaited<ReturnType<typeof client.marketplaceSellers.listSellers>>[number];
const LABEL: Record<Status, string> = { pending: "Waiting", approved: "Approved", rejected: "Rejected", suspended: "Suspended" };

/** Stores asking to sell to other stores (ADR-081). Their GSTIN and FSSAI are reviewed under Business documents. */
export function MarketplaceSellers() {
  const canReview = useHasRole("platform_admin");
  const [status, setStatus] = useState<Status>("pending");
  const [asking, setAsking] = useState<{ seller: Seller; decision: "rejected" | "suspended" } | null>(null);
  const [reason, setReason] = useState("");
  const query = useQuery({ queryKey: ["platform", "marketplace-sellers", status], queryFn: () => client.marketplaceSellers.listSellers({ status }) });

  async function review(s: Seller, decision: "approved" | "rejected" | "suspended", why?: string) {
    try {
      await client.marketplaceSellers.review({ tenantId: s.tenantId, decision, ...(why ? { reason: why } : {}) });
      toast.success("Saved");
    } catch (err) {
      toast.error(messageOf(err, "Could not save"));
    }
    await query.refetch();
  }

  if (query.isLoading) return <PageSkeleton />;
  return (
    <PageContainer size="full">
      <PageHeader title="Marketplace sellers" description="Stores that want other stores to buy from them. Nothing of theirs is shown until approved." />
      <ScrollTabs value={status} onChange={(v) => setStatus(v as Status)} tabs={(Object.keys(LABEL) as Status[]).map((s) => ({ id: s, label: LABEL[s] }))} />
      {query.error && !query.data ? (
        <LoadError error={query.error} what="marketplace sellers" onRetry={() => void query.refetch()} />
      ) : (
        <StaticTable
          rows={query.data ?? []}
          getRowId={(s) => s.tenantId}
          empty={{ title: status === "pending" ? "Nothing to review" : "Nothing here", description: "Sellers appear here after they save their profile." }}
          columns={[
            { id: "store", header: "Store", cell: (s) => s.storeName },
            { id: "name", header: "Seller name", cell: (s) => s.displayName },
            { id: "place", header: "Place", cell: (s) => `${s.city}, ${s.state}` },
            { id: "about", header: "About", cell: (s) => <span className="block max-w-72 truncate" title={s.about}>{s.about}</span> },
            { id: "sent", header: "Submitted", cell: (s) => fmtDate(s.submittedAt) },
          ]}
          card={(s) => ({ title: s.storeName, lines: [s.displayName, `${s.city}, ${s.state}`, s.reason ?? ""] })}
          rowActions={(s) => (
            <RowMenu
              label={s.storeName}
              actions={[
                canReview && s.status !== "approved" && { label: "Approve", icon: CheckCircle2, onSelect: () => void review(s, "approved") },
                canReview && s.status === "pending" && { label: "Reject", icon: XCircle, destructive: true, onSelect: () => (setReason(""), setAsking({ seller: s, decision: "rejected" })) },
                canReview && s.status === "approved" && { label: "Suspend", icon: PauseCircle, destructive: true, onSelect: () => (setReason(""), setAsking({ seller: s, decision: "suspended" })) },
              ]}
            />
          )}
        />
      )}
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(o) => !o && setAsking(null)}
        title={asking?.decision === "suspended" ? "Suspend this seller?" : "Reject this seller?"}
        description="The store sees your reason."
        confirmLabel={asking?.decision === "suspended" ? "Suspend" : "Reject"}
        destructive
        confirmDisabled={!reason.trim()}
        onConfirm={() => {
          const a = asking;
          setAsking(null);
          if (a) void review(a.seller, a.decision, reason.trim());
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="seller-reason">Reason</Label>
          <Textarea id="seller-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </ConfirmDialog>
    </PageContainer>
  );
}
