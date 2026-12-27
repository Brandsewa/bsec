import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Pencil } from "lucide-react";
import { Button, PageContainer, PageHeader, ScrollTabs, StatusBadge } from "@bs/ui";
import { renderPlanBullet, type PlanEditorPlan } from "@bs/contracts";
import { PageState } from "../../components/page-state.tsx";
import { client } from "../../lib/orpc.ts";
import { money, plural } from "../../lib/format.ts";
import { useTab } from "../../lib/url-intents.ts";
import { useHasRole } from "../../lib/user-context.tsx";
import { CompareEditor } from "../plans/CompareEditor.tsx";
import { PlanEditDialog } from "../plans/PlanEditDialog.tsx";
import { LimitsTab } from "./Limits.tsx";

interface Counts {
  paid: number;
  trial: number;
  free: number;
  pastDue: number;
}

/** One plan as merchants see it, plus who is on it. */
function PlanCard({ plan, counts, onEdit }: { plan: PlanEditorPlan; counts: Counts | undefined; onEdit?: (() => void) | undefined }) {
  const lines = plan.cardBullets.map((b) => renderPlanBullet(b, plan.limits)).filter((t): t is string => Boolean(t));
  const on = counts ? [counts.paid && `${counts.paid} paid`, counts.trial && `${counts.trial} on trial`, counts.pastDue && `${counts.pastDue} past due`, counts.free && `${counts.free} free`].filter(Boolean) : [];
  return (
    <article className="flex flex-col rounded-(--radius-card) border border-border-soft bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-foreground">
            {plan.name}
            {plan.badge ? <StatusBadge tone="brand" label={plan.badge} className="normal-case" /> : null}
            {plan.isPublic ? null : <StatusBadge tone="neutral" label="Hidden" />}
          </h2>
          {plan.tagline || plan.audience ? <p className="mt-0.5 text-sm text-muted-foreground">{[plan.tagline, plan.audience].filter(Boolean).join(". ")}</p> : null}
        </div>
        {onEdit ? (
          <Button variant="outline" size="sm" className="bg-card" onClick={onEdit} aria-label={`Edit ${plan.name}`}>
            <Pencil aria-hidden /> Edit
          </Button>
        ) : null}
      </div>
      <p className="mt-3 text-2xl font-semibold text-foreground tabular-nums">
        {money(plan.priceMonthlyPaise, "INR")} <span className="text-sm font-normal text-muted-foreground">a month</span>
      </p>
      <p className="text-sm text-muted-foreground">
        {money(plan.priceYearlyPaise, "INR")} a year. {/* No dollar price of its own: billing charges the rupee price / 80. */}
        {plan.priceMonthlyUsdCents != null ? `${money(plan.priceMonthlyUsdCents, "USD")} a month outside India.` : `Outside India ${money(Math.round(plan.priceMonthlyPaise / 80), "USD")} a month, converted from rupees.`}
      </p>
      <ul className="mt-3 grid flex-1 content-start gap-1.5 border-t border-border-soft pt-3 text-sm">
        {lines.length === 0 ? <li className="text-muted-foreground">Nothing is listed on this plan's card yet.</li> : null}
        {lines.map((t) => (
          <li key={t} className="flex items-start gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            {t}
          </li>
        ))}
      </ul>
      <p className="mt-3 border-t border-border-soft pt-3 text-sm text-muted-foreground">
        {on.length ? `${plural((counts?.paid ?? 0) + (counts?.trial ?? 0) + (counts?.free ?? 0) + (counts?.pastDue ?? 0), "store")}: ${on.join(", ")}` : "No stores yet"}. Size {plan.tier}.
      </p>
    </article>
  );
}

export function PlansAndLimits() {
  const canEdit = useHasRole("platform_admin");
  const [tab, setTab] = useTab(["plans", "compare", "limits"], { matrix: "limits", tiers: "limits" });
  const [showTest, setShowTest] = useState(false);
  const [editing, setEditing] = useState<PlanEditorPlan | null>(null);
  const editor = useQuery({ queryKey: ["platform", "plan-editor"], queryFn: () => client.plans.editor() });
  const list = useQuery({ queryKey: ["platform", "plans"], queryFn: () => client.plans.list() });
  const countsOf = (code: string): Counts | undefined => {
    const p = list.data?.find((x) => x.code === code);
    return p ? { paid: p.activeSubscribersCount, trial: p.trialStoresCount, free: p.freeStoresCount, pastDue: p.pastDueStoresCount } : undefined;
  };

  return (
    <PageState query={editor} what="the plans">
      {(data) => {
        const testCount = data.plans.filter((p) => p.isTest).length;
        const plansBySize: Record<string, string[]> = {};
        for (const p of data.plans) (plansBySize[p.tier] ??= []).push(p.name);
        return (
          <PageContainer size="full">
            <PageHeader title="Plans & limits" description="What merchants can buy, what each plan includes, and how much a store may use." />
            <ScrollTabs
              value={tab}
              onChange={(v) => setTab(v as typeof tab)}
              tabs={[
                { id: "plans", label: "Plans" },
                { id: "compare", label: "Comparison table" },
                { id: "limits", label: "Limits by size" },
              ]}
            />
            {tab === "plans" ? (
              <>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {data.plans
                    .filter((p) => showTest || !p.isTest)
                    .map((p) => (
                      <PlanCard key={p.id} plan={p} counts={countsOf(p.code)} onEdit={canEdit ? () => setEditing(p) : undefined} />
                    ))}
                </div>
                {testCount > 0 ? (
                  <Button size="sm" variant="ghost" className="justify-self-start" aria-expanded={showTest} onClick={() => setShowTest((v) => !v)}>
                    {showTest ? "Hide test plans" : `Show ${plural(testCount, "test plan")}`}
                  </Button>
                ) : null}
              </>
            ) : null}
            {tab === "compare" ? canEdit ? <CompareEditor key={editor.dataUpdatedAt} view={data} onSaved={() => void editor.refetch()} /> : <p className="text-sm text-muted-foreground">Only platform admins can edit the comparison table.</p> : null}
            {tab === "limits" ? <LimitsTab plansBySize={plansBySize} /> : null}
            {editing ? (
              <PlanEditDialog
                plan={editing}
                onClose={() => setEditing(null)}
                onSaved={() => {
                  setEditing(null);
                  void editor.refetch();
                  void list.refetch();
                }}
              />
            ) : null}
          </PageContainer>
        );
      }}
    </PageState>
  );
}
