import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, ConfirmDialog, EmptyState, InfoTip, PageContainer, PageHeader, StatusBadge, Switch, toast } from "@bs/ui";
import type { PlatformFeatureFlag } from "@bs/contracts";
import { PageState } from "../components/page-state.tsx";
import { RowMenu } from "../components/row-menu.tsx";
import { TypedConfirm } from "../components/typed-confirm.tsx";
import { client } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { words } from "../lib/format.ts";
import { useHasRole } from "../lib/user-context.tsx";

/** What stops working when a core flag goes off. These three reach every store, so turning one off asks for its key to be typed. */
const CORE: Record<string, { name: string; effect: string }> = {
  catalog: { name: "Product catalogue", effect: "Product pages, collections and search stop working on every store." },
  checkout: { name: "Checkout", effect: "No store can take an order until you turn it back on." },
  fulfillment: { name: "Order fulfilment", effect: "No store can pack, ship or mark an order as delivered." },
};
const flagName = (key: string) => CORE[key]?.name ?? words(key);

type Change = { flag: PlatformFeatureFlag; to: "on" | "off" | "stop" | "resume" | "permanent" | "restore" };

/** What each change does, in words, before it happens. */
function describe({ flag, to }: Change): { title: string; description: string; confirm: string; danger: boolean } {
  const name = flagName(flag.key);
  const effect = CORE[flag.key]?.effect ?? "Every store loses this feature unless it was switched on for that store.";
  switch (to) {
    case "on":
      return { title: `Turn on ${name}?`, description: "Every store gets this feature, unless it was switched off for that store.", confirm: "Turn on", danger: false };
    case "off":
      return { title: `Turn off ${name}?`, description: effect, confirm: "Turn off", danger: true };
    case "stop":
      return { title: `Stop ${name} for everyone?`, description: `${CORE[flag.key]?.effect ?? "This feature stops on every store."} An emergency stop also overrides stores that have it switched on.`, confirm: "Stop for everyone", danger: true };
    case "resume":
      return { title: `End the emergency stop on ${name}?`, description: `It goes back to its normal setting: ${flag.defaultOn ? "on" : "off"} for every store.`, confirm: "End the stop", danger: false };
    case "permanent":
      return { title: `Make ${name} permanent?`, description: "It will always be on, and its switches go away. Only the platform owner can bring them back.", confirm: "Make permanent", danger: false };
    case "restore":
      return { title: `Bring back the switch for ${name}?`, description: "It returns to the release list with its switch and emergency stop.", confirm: "Bring back", danger: false };
  }
}

export function Features() {
  const canManage = useHasRole("platform_admin");
  const canRestore = useHasRole("platform_owner");
  const [showRetired, setShowRetired] = useState(false);
  const [change, setChange] = useState<Change | null>(null);
  const [busy, setBusy] = useState(false);
  const query = useQuery({ queryKey: ["platform", "features"], queryFn: () => client.features.list() });

  async function apply() {
    if (!change) return;
    const { flag, to } = change;
    setBusy(true);
    try {
      if (to === "permanent") await client.features.retire({ featureKey: flag.key });
      else if (to === "restore") await client.features.restore({ featureKey: flag.key });
      else if (to === "stop" || to === "resume") await client.features.update({ featureKey: flag.key, defaultOn: flag.defaultOn, killSwitch: to === "stop" });
      else await client.features.update({ featureKey: flag.key, defaultOn: to === "on" });
      toast.success(`${flagName(flag.key)}: ${{ on: "turned on", off: "turned off", stop: "stopped for everyone", resume: "back to normal", permanent: "made permanent", restore: "switch is back" }[to]}`);
      setChange(null);
      void query.refetch();
    } catch (err) {
      toast.error(messageOf(err, "Could not change the feature"));
    } finally {
      setBusy(false);
    }
  }

  const row = (f: PlatformFeatureFlag) => {
    const name = flagName(f.key);
    const retired = Boolean(f.retiredAt);
    const ready = f.defaultOn && !f.killSwitch;
    return (
      <li key={f.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-foreground">{name}</span>
            {f.killSwitch && !retired ? <StatusBadge tone="destructive" label="Stopped for everyone" className="normal-case" /> : null}
            {retired ? <StatusBadge tone="neutral" label="Always on" className="normal-case" /> : null}
          </div>
          {f.description ? <p className="text-xs text-muted-foreground">{f.description}</p> : null}
          <p className="font-mono text-xs text-muted-foreground">{f.key}</p>
        </div>
        <div className="flex items-center gap-3">
          {retired ? (
            canRestore ? (
              <Button size="sm" variant="outline" className="bg-card" onClick={() => setChange({ flag: f, to: "restore" })}>
                Bring back switch
              </Button>
            ) : null
          ) : (
            <>
              <span className="w-6 text-right text-xs text-muted-foreground" aria-hidden>
                {f.defaultOn ? "On" : "Off"}
              </span>
              <Switch aria-label={`${name} for every store`} checked={f.defaultOn} disabled={!canManage || f.killSwitch} onCheckedChange={(on) => setChange({ flag: f, to: on ? "on" : "off" })} />
              {canManage ? (
                <RowMenu
                  label={name}
                  actions={[
                    f.kind !== "kill_switch" && { label: ready ? "Make permanent" : "Make permanent (turn it on first)", disabled: !ready, onSelect: () => setChange({ flag: f, to: "permanent" }) },
                    f.killSwitch
                      ? { label: "End the emergency stop", onSelect: () => setChange({ flag: f, to: "resume" }) }
                      : { label: "Emergency stop", destructive: true, separated: f.kind !== "kill_switch", onSelect: () => setChange({ flag: f, to: "stop" }) },
                  ]}
                />
              ) : null}
            </>
          )}
        </div>
      </li>
    );
  };

  return (
    <PageState query={query} what="the feature flags">
      {(flags) => {
        const active = flags.filter((f) => !f.retiredAt);
        const retired = flags.filter((f) => f.retiredAt);
        const sections = [
          { title: "Core services", hint: "The parts every store depends on. Turning one off, or stopping it, asks you to type its key.", flags: active.filter((f) => f.kind === "kill_switch") },
          { title: "Release switches", hint: "Features being rolled out. Once one is settled, make it permanent to take it off this list.", flags: active.filter((f) => f.kind !== "kill_switch") },
          ...(showRetired ? [{ title: "Permanent features", hint: "Always on. Kept here so the owner can bring a switch back.", flags: retired }] : []),
        ].filter((s) => s.flags.length > 0);
        const text = change ? describe(change) : null;
        const typed = change && CORE[change.flag.key] && (change.to === "off" || change.to === "stop") ? change.flag.key : null;
        return (
          <PageContainer>
            <PageHeader
              title="Feature flags"
              description="Switch a feature on or off for every store. To change one store only, open that store."
              aside={
                retired.length > 0 ? (
                  <Button size="sm" variant="outline" className="bg-card" onClick={() => setShowRetired((v) => !v)} aria-pressed={showRetired}>
                    {showRetired ? "Hide permanent" : `Show permanent (${retired.length})`}
                  </Button>
                ) : undefined
              }
            />
            {sections.length === 0 ? <EmptyState title="No feature flags" description="Features with a switch show up here." /> : null}
            {sections.map((s) => (
              <section key={s.title} className="grid gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  {s.title}
                  <InfoTip>{s.hint}</InfoTip>
                </h2>
                <ul className="divide-y divide-border-soft rounded-lg border border-border bg-card">{s.flags.map(row)}</ul>
              </section>
            ))}

            {text ? (
              typed ? (
                <TypedConfirm open onClose={() => setChange(null)} title={text.title} description={text.description} phrase={typed} confirmLabel={text.confirm} pending={busy} onConfirm={() => void apply()} />
              ) : (
                <ConfirmDialog open onOpenChange={(o) => !o && setChange(null)} title={text.title} description={text.description} confirmLabel={text.confirm} destructive={text.danger} pending={busy} onConfirm={() => void apply()} />
              )
            ) : null}
          </PageContainer>
        );
      }}
    </PageState>
  );
}
