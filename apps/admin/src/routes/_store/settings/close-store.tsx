import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Button, Field, Input, Label, PageSkeleton, SimpleSelect, Textarea, toast } from "@bs/ui";
import { formatMoney } from "@bs/contracts/money";
import { SettingsCard, SettingsNote, SettingsPageFrame } from "../../../components/settings/settings-page.tsx";
import { fetchAllPages } from "../../../components/data-table/fetch-all.ts";
import { downloadCsv, toCsv } from "../../../lib/csv.ts";
import { client, orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";

export const Route = createFileRoute("/_store/settings/close-store")({
  pendingComponent: () => <PageSkeleton />,
  component: CloseStorePage,
});

const REASONS = [
  { value: "not_selling", label: "I am no longer selling" },
  { value: "moving_platform", label: "I am moving to another platform" },
  { value: "too_expensive", label: "It costs too much" },
  { value: "missing_features", label: "Something I need is missing" },
  { value: "temporary_break", label: "I am taking a break" },
  { value: "other", label: "Another reason" },
] as const;
type ReasonCode = (typeof REASONS)[number]["value"];

const REVIEW_EXPORT_HEADER = ["product_handle", "reviewer_name", "rating", "title", "body", "status", "date", "source", "reply"];
const TITLE = "Close store";

/** Only the owner can close their store (ADR-075). Steps: what stops, export, reason, store name, password. */
function CloseStorePage() {
  const query = useQuery(orpc.admin.storeClosure.get.queryOptions());
  const close = useMutation(orpc.admin.storeClosure.close.mutationOptions());
  const submittingRef = useRef(false);
  const [exporting, setExporting] = useState<"products" | "reviews" | null>(null);
  const [reasonCode, setReasonCode] = useState<ReasonCode | "">("");
  const [reason, setReason] = useState("");
  const [confirmName, setConfirmName] = useState("");
  const [password, setPassword] = useState("");

  async function exportProducts() {
    setExporting("products");
    try {
      let header: string[] = [];
      const rows: string[][] = [];
      let cursor: string | undefined;
      let products = 0;
      do {
        const page = await client.admin.products.exportRows({ fields: "all", ...(cursor ? { cursor } : {}), limit: 200 });
        header = page.header;
        rows.push(...page.rows);
        products += page.products;
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      if (products === 0) {
        toast.info("There are no products to export.");
      } else {
        downloadCsv(`products-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(header, rows));
        toast.success(`Exported ${products.toLocaleString("en-IN")} product${products === 1 ? "" : "s"}.`);
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(null);
    }
  }

  async function exportReviews() {
    setExporting("reviews");
    try {
      const { rows } = await fetchAllPages((offset, limit) => client.admin.reviews.list({ limit, offset }));
      if (rows.length === 0) {
        toast.info("There are no reviews to export.");
      } else {
        downloadCsv(
          `reviews-${new Date().toISOString().slice(0, 10)}.csv`,
          toCsv(
            REVIEW_EXPORT_HEADER,
            rows.map((r) => [r.productSlug ?? "", r.reviewerName, r.rating, r.title ?? "", r.body, r.status, r.createdAt.slice(0, 10), r.source ?? "customer", r.replyText ?? ""]),
          ),
        );
        toast.success(`Exported ${rows.length} review${rows.length === 1 ? "" : "s"}.`);
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(null);
    }
  }

  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    return (
      <SettingsPageFrame title={TITLE}>
        <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>
      </SettingsPageFrame>
    );
  }
  const data = query.data;
  if (!data.isOwner) {
    return (
      <SettingsPageFrame title={TITLE}>
        <p className="text-sm text-muted-foreground">Only the store owner can close the store.</p>
      </SettingsPageFrame>
    );
  }

  const blocked = data.blockers.length > 0;
  const { openOrders, unpaidRefunds, shipmentsInProgress } = data.warnings;
  const warnings = [
    openOrders > 0 ? (openOrders === 1 ? "1 order is not fulfilled yet" : `${openOrders} orders are not fulfilled yet`) : null,
    unpaidRefunds > 0 ? (unpaidRefunds === 1 ? "1 refund is not completed" : `${unpaidRefunds} refunds are not completed`) : null,
    shipmentsInProgress > 0 ? (shipmentsInProgress === 1 ? "1 shipment is still in progress" : `${shipmentsInProgress} shipments are still in progress`) : null,
  ].filter((w): w is string => w !== null);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingRef.current || close.isPending) return;
    if (!reasonCode) {
      toast.error("Choose a reason.");
      return;
    }
    submittingRef.current = true;
    close.mutate(
      { confirmName, password, reasonCode, ...(reason.trim() ? { reason: reason.trim() } : {}) },
      {
        onSuccess: () => window.location.assign("/"),
        onError: (err) => {
          const msg = errorMessage(err);
          if (/already closed/i.test(msg)) {
            window.location.assign("/");
            return;
          }
          submittingRef.current = false;
          toast.error(msg);
        },
      },
    );
  }

  return (
    <SettingsPageFrame title={TITLE}>
      <SettingsCard title="What happens when you close">
        <ul className="list-disc space-y-1.5 ps-5 text-sm text-muted-foreground">
          <li>Shoppers see a “store closed” page. No checkout, no product feeds, no marketing e-mail.</li>
          <li>Automatic plan payment stops. A period you already paid for stays yours until it ends.</li>
          <li>Payment and refund notices from your gateway are still recorded.</li>
          <li>Your data is kept for at least {data.retentionDays} days. You can reactivate on any day while it exists. Deletion is never automatic.</li>
          <li>Your dashboard becomes read-only except billing and reactivation.</li>
        </ul>
      </SettingsCard>

      <SettingsCard title="Take a copy of your data" description="Export before you close. While the store is closed you only see the closed screen and billing.">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={exporting !== null} onClick={() => void exportProducts()}>
            {exporting === "products" ? "Exporting…" : "Export products"}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={exporting !== null} onClick={() => void exportReviews()}>
            {exporting === "reviews" ? "Exporting…" : "Export reviews"}
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">For a full copy of orders and customers, ask support before closing.</p>
      </SettingsCard>

      {blocked ? (
        <SettingsCard title="Pay what is owed first">
          <ul role="alert" className="space-y-1.5 text-sm text-foreground">
            {data.blockers.map((b) => (
              <li key={b.description}>
                {b.description}
                {b.amountMinor === null ? "" : `: ${formatMoney(b.amountMinor, b.currency)}`}
              </li>
            ))}
          </ul>
          <Button className="mt-3" size="sm" nativeButton={false} render={<Link to="/settings/plan-and-billing" />}>Pay in Plan and billing</Button>
        </SettingsCard>
      ) : (
        <SettingsCard title="Close your store">
          {warnings.length > 0 ? (
            <SettingsNote tone="warning">
              <p className="font-medium">Finish these first if you can:</p>
              <ul className="list-disc ps-5">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </SettingsNote>
          ) : null}
          {!data.hasPassword ? (
            <div className="space-y-3 text-sm">
              <p className="font-medium text-foreground">Set a password before you can close the store</p>
              <p className="text-muted-foreground">
                You sign in with Google or an emailed code, so your account has no password yet. Closing a store has to be confirmed with one. We will email you a link to choose it; then come back to this page.
              </p>
              <Button size="sm" nativeButton={false} render={<Link to="/forgot-password" />}>Set a password</Button>
            </div>
          ) : (
            <form onSubmit={submit} className="grid items-start gap-4 md:grid-cols-2">
              <Field id="close-reason-code" label="Why are you closing?">
                <SimpleSelect id="close-reason-code" value={reasonCode} placeholder="Choose a reason" onChange={(v) => setReasonCode(v as ReasonCode)} options={REASONS.map((r) => ({ value: r.value, label: r.label }))} />
              </Field>
              <div className="md:col-span-2">
              <Field id="close-reason" label="Anything we should know (optional)">
                <Textarea id="close-reason" name="reason" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="close-name">Type your store name, {data.storeName}, to confirm</Label>
                <Input id="close-name" name="confirmName" required autoComplete="off" autoCorrect="off" spellCheck={false} value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="close-password">Your password</Label>
                <Input id="close-password" name="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <Button type="submit" variant="destructive" disabled={close.isPending} className="justify-self-start md:col-span-2">
                {close.isPending ? "Closing…" : "Close store"}
              </Button>
            </form>
          )}
        </SettingsCard>
      )}
    </SettingsPageFrame>
  );
}
