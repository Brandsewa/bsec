import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, FileText, XCircle } from "lucide-react";
import { ConfirmDialog, Label, PageContainer, PageHeader, PageSkeleton, ScrollTabs, StatusBadge, Textarea, toast } from "@bs/ui";
import type { ComplianceReviewItem } from "@bs/contracts";
import { LoadError } from "../components/page-state.tsx";
import { StaticTable } from "../components/parts.tsx";
import { RowMenu } from "../components/row-menu.tsx";
import { client } from "../lib/orpc.ts";
import { fmtDate } from "../lib/format.ts";
import { messageOf } from "../lib/errors.ts";
import { useHasRole } from "../lib/user-context.tsx";

type Status = ComplianceReviewItem["status"];
const TONE = { pending: ["Waiting", "warning"], verified: ["Verified", "success"], rejected: ["Rejected", "destructive"] } as const;
const what = (d: ComplianceReviewItem) => (d.kind === "gst" ? "GSTIN" : `FSSAI ${d.fssaiType ?? ""}`.trim());
const detail = (d: ComplianceReviewItem) => (d.kind === "gst" ? `${d.legalName ?? ""}, ${d.state ?? ""}` : `Expires ${fmtDate(d.expiresOn)}${d.expired ? " (expired)" : ""}`);

/** GSTIN and FSSAI details stores in India submitted (ADR-077): open the certificate, then verify or reject. */
export function Compliance() {
  const canReview = useHasRole("platform_admin");
  const [status, setStatus] = useState<Status>("pending");
  const [rejecting, setRejecting] = useState<ComplianceReviewItem | null>(null);
  const [reason, setReason] = useState("");
  const query = useQuery({ queryKey: ["platform", "compliance", status], queryFn: () => client.compliance.list({ status }) });

  async function openCertificate(d: ComplianceReviewItem) {
    try {
      const { url } = await client.compliance.certificate({ id: d.id });
      window.open(url, "_blank", "noopener");
    } catch (err) {
      toast.error(messageOf(err, "Could not open the certificate"));
    }
  }
  async function review(d: ComplianceReviewItem, decision: "verified" | "rejected", why?: string) {
    try {
      await client.compliance.review({ id: d.id, decision, ...(why ? { reason: why } : {}) });
      toast.success(decision === "verified" ? "Verified" : "Rejected");
    } catch (err) {
      toast.error(messageOf(err, "Could not save the review"));
    }
    await query.refetch();
  }

  if (query.isLoading) return <PageSkeleton />;
  return (
    <PageContainer size="full">
      <PageHeader title="Business documents" description="GSTIN and FSSAI details from stores in India. A verified FSSAI number is shown on the store's invoices and footer." />
      <ScrollTabs value={status} onChange={(v) => setStatus(v as Status)} tabs={(["pending", "verified", "rejected"] as const).map((s) => ({ id: s, label: TONE[s][0] }))} />
      {query.error && !query.data ? (
        <LoadError error={query.error} what="business documents" onRetry={() => void query.refetch()} />
      ) : (
        <StaticTable
          rows={query.data ?? []}
          getRowId={(d) => d.id}
          empty={{ title: status === "pending" ? "Nothing to review" : "Nothing here", description: "Submissions from stores appear here." }}
          columns={[
            { id: "store", header: "Store", cell: (d) => d.storeName },
            { id: "kind", header: "Document", cell: (d) => what(d) },
            { id: "number", header: "Number", cell: (d) => <span className="font-mono">{d.number}</span> },
            { id: "detail", header: "Details", cell: (d) => detail(d) },
            { id: "sent", header: "Submitted", cell: (d) => fmtDate(d.submittedAt) },
            { id: "status", header: "State", cell: (d) => <StatusBadge tone={TONE[d.status][1]} label={TONE[d.status][0]} /> },
          ]}
          card={(d) => ({ title: d.storeName, badge: <StatusBadge tone={TONE[d.status][1]} label={TONE[d.status][0]} />, lines: [`${what(d)} ${d.number}`, detail(d), d.rejectionReason ?? ""] })}
          rowActions={(d) => (
            <RowMenu
              label={d.storeName}
              actions={[
                canReview && { label: "Open certificate", icon: FileText, onSelect: () => void openCertificate(d) },
                canReview && d.status === "pending" && { label: "Verify", icon: CheckCircle2, onSelect: () => void review(d, "verified") },
                canReview && d.status === "pending" && { label: "Reject", icon: XCircle, destructive: true, onSelect: () => (setReason(""), setRejecting(d)) },
              ]}
            />
          )}
        />
      )}
      <ConfirmDialog
        open={rejecting !== null}
        onOpenChange={(o) => !o && setRejecting(null)}
        title="Reject these details?"
        description="The store sees your reason and can submit again."
        confirmLabel="Reject"
        destructive
        confirmDisabled={!reason.trim()}
        onConfirm={() => {
          const d = rejecting;
          setRejecting(null);
          if (d) void review(d, "rejected", reason.trim());
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="reject-reason">Reason</Label>
          <Textarea id="reject-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </ConfirmDialog>
    </PageContainer>
  );
}
