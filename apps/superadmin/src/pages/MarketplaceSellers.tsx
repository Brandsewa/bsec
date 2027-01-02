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

type Status = "pending" | "approved" | "rejected" | "suspended" | "reviews";
type Seller = Awaited<ReturnType<typeof client.marketplaceSellers.listSellers>>[number];
const LABEL: Record<Status, string> = { pending: "Waiting", approved: "Approved", rejected: "Rejected", suspended: "Suspended", reviews: "Reviews" };

/** Stores asking to sell to other stores (ADR-081). Their GSTIN and FSSAI are reviewed under Business documents. */
export function MarketplaceSellers() {
  const canReview = useHasRole("platform_admin");
  const [status, setStatus] = useState<Status>("pending");
  const [asking, setAsking] = useState<{ seller: Seller; decision: "rejected" | "suspended" } | null>(null);
  const [reason, setReason] = useState("");
  const query = useQuery({ queryKey: ["platform", "marketplace-sellers", status], queryFn: () => (status === "reviews" ? Promise.resolve<Seller[]>([]) : client.marketplaceSellers.listSellers({ status })) });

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
      {status === "reviews" ? (
        <Reviews canReview={canReview} />
      ) : query.error && !query.data ? (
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

/** Reseller reviews of sellers. Hiding one removes it from the seller's profile and average. */
function Reviews({ canReview }: { canReview: boolean }) {
  const query = useQuery({ queryKey: ["platform", "marketplace-reviews"], queryFn: () => client.marketplaceSellers.listReviews() });
  if (query.isLoading) return <PageSkeleton />;
  if (query.error && !query.data) return <LoadError error={query.error} what="marketplace reviews" onRetry={() => void query.refetch()} />;
  return (
    <StaticTable
      rows={query.data ?? []}
      getRowId={(r) => r.id}
      empty={{ title: "No reviews yet", description: "Resellers review a seller after an order is delivered." }}
      columns={[
        { id: "seller", header: "Seller", cell: (r) => r.sellerName },
        { id: "by", header: "Reseller", cell: (r) => r.resellerName },
        { id: "rating", header: "Stars", cell: (r) => r.rating },
        { id: "body", header: "Review", cell: (r) => <span className="block max-w-96 truncate" title={r.body}>{r.body}</span> },
        { id: "state", header: "Shown", cell: (r) => (r.hidden ? "Hidden" : "Yes") },
      ]}
      card={(r) => ({ title: r.sellerName, lines: [`${r.rating} out of 5 by ${r.resellerName}`, r.body, r.hidden ? "Hidden" : ""] })}
      rowActions={(r) => (
        <RowMenu
          label={r.sellerName}
          actions={[
            canReview && {
              label: r.hidden ? "Show" : "Hide",
              icon: r.hidden ? CheckCircle2 : PauseCircle,
              onSelect: () =>
                void client.marketplaceSellers
                  .setReviewHidden({ id: r.id, hidden: !r.hidden })
                  .then(() => query.refetch())
                  .catch((err: unknown) => toast.error(messageOf(err, "Could not save"))),
            },
          ]}
        />
      )}
    />
  );
}
