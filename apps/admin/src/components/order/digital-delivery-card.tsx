import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, InfoTip, Input, Sheet, SheetContent, SheetHeader, SheetTitle, toast } from "@bs/ui";
import type { DigitalEntitlementRow } from "@bs/contracts/digital";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";

function when(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
}

/** Digital delivery for one order: what each line granted, its downloads, and the staff actions (ADR-060). Renders nothing for an order without digital items. */
export function DigitalDeliveryCard({ orderId, canWrite }: { orderId: string; canWrite: boolean }) {
  const queryClient = useQueryClient();
  const query = useQuery(orpc.admin.digital.orderEntitlements.queryOptions({ input: { orderId } }));
  const refresh = () => void queryClient.invalidateQueries({ queryKey: orpc.admin.digital.key() });
  const [logFor, setLogFor] = useState<DigitalEntitlementRow | null>(null);
  const [extendFor, setExtendFor] = useState<DigitalEntitlementRow | null>(null);
  const [revokeFor, setRevokeFor] = useState<DigitalEntitlementRow | null>(null);
  const [resetFor, setResetFor] = useState<DigitalEntitlementRow | null>(null);

  const done = (msg: string) => () => {
    toast.success(msg);
    refresh();
  };
  const fail = (err: unknown) => toast.error(errorMessage(err));
  const resend = useMutation(orpc.admin.digital.resend.mutationOptions({ onSuccess: done("Email sent again"), onError: fail }));
  const reset = useMutation(orpc.admin.digital.resetDownloads.mutationOptions({ onSuccess: () => { done("Downloads reset")(); setResetFor(null); }, onError: fail }));
  const restore = useMutation(orpc.admin.digital.restore.mutationOptions({ onSuccess: done("Access restored"), onError: fail }));

  const items = query.data?.items ?? [];
  if (items.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Digital delivery</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {items.map((e) => {
          const state = e.revokedAt ? "revoked" : e.expiresAt && new Date(e.expiresAt) < new Date() ? "expired" : "active";
          return (
            <div key={e.id} className="grid gap-2 rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-foreground">
                  {e.productTitle}
                  {e.variantTitle ? <span className="text-muted-foreground"> · {e.variantTitle}</span> : null}
                </p>
                <div className="flex items-center gap-1.5">
                  {e.flagged ? (
                    <Badge variant="destructive" className="gap-1">
                      <AlertTriangle className="h-3 w-3" aria-hidden />
                      Shared?
                    </Badge>
                  ) : null}
                  <Badge variant={state === "active" ? "secondary" : "destructive"}>{state === "active" ? "Active" : state === "expired" ? "Expired" : "Revoked"}</Badge>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Granted {when(e.grantedAt)}
                {e.expiresAt ? ` · expires ${when(e.expiresAt)}` : " · no expiry"}
                {` · ${e.downloadsUsed} download${e.downloadsUsed === 1 ? "" : "s"}`}
                {e.downloadLimit !== null ? ` of ${e.downloadLimit + e.extraDownloads} per file` : ""}
                {e.revokedAt ? ` · revoked: ${e.revokeReason ?? ""}` : ""}
              </p>
              {e.flagged ? <p className="text-xs text-muted-foreground">{e.distinctIps24h} different networks used this in the last day. It may be shared. Nothing was blocked; you decide.</p> : null}
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" variant="outline" size="sm" onClick={() => setLogFor(e)}>
                  Download log
                </Button>
                {canWrite ? (
                  <>
                    <Button type="button" variant="outline" size="sm" disabled={resend.isPending || state === "revoked"} onClick={() => resend.mutate({ id: e.id })}>
                      Resend email
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={state === "revoked"} onClick={() => setResetFor(e)}>
                      Reset downloads
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={state === "revoked"} onClick={() => setExtendFor(e)}>
                      Extend
                    </Button>
                    {state === "revoked" ? (
                      <Button type="button" variant="outline" size="sm" disabled={restore.isPending} onClick={() => restore.mutate({ id: e.id })}>
                        Restore access
                      </Button>
                    ) : (
                      <Button type="button" variant="outline" size="sm" onClick={() => setRevokeFor(e)}>
                        Revoke
                      </Button>
                    )}
                  </>
                ) : null}
              </div>
            </div>
          );
        })}
      </CardContent>

      {logFor ? <LogSheet entitlement={logFor} onClose={() => setLogFor(null)} /> : null}
      {extendFor ? <ExtendDialog entitlement={extendFor} onClose={() => setExtendFor(null)} onDone={refresh} /> : null}
      {revokeFor ? <RevokeDialog entitlement={revokeFor} onClose={() => setRevokeFor(null)} onDone={refresh} /> : null}
      <ConfirmDialog
        open={resetFor !== null}
        onOpenChange={(o) => !o && setResetFor(null)}
        title="Reset the download count?"
        description="The buyer gets their full number of downloads again for every file in this purchase."
        confirmLabel="Reset"
        pending={reset.isPending}
        onConfirm={() => resetFor && reset.mutate({ id: resetFor.id })}
      />
    </Card>
  );
}

function LogSheet({ entitlement, onClose }: { entitlement: DigitalEntitlementRow; onClose: () => void }) {
  const log = useQuery(orpc.admin.digital.downloadLog.queryOptions({ input: { id: entitlement.id } }));
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-[40vw] min-w-[360px] max-w-full overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Download log: {entitlement.productTitle}</SheetTitle>
        </SheetHeader>
        <div className="px-4 pb-4">
          {log.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
          {log.data && log.data.items.length === 0 ? <p className="text-sm text-muted-foreground">Nothing has been downloaded yet.</p> : null}
          <ul className="divide-y divide-border">
            {(log.data?.items ?? []).map((l, i) => (
              <li key={`${l.at}-${i}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 truncate text-foreground">{l.assetName}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {l.outcome} · {when(l.at)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function ExtendDialog({ entitlement, onClose, onDone }: { entitlement: DigitalEntitlementRow; onClose: () => void; onDone: () => void }) {
  const [days, setDays] = useState(entitlement.expiresAt ? 30 : 0);
  const [extra, setExtra] = useState(0);
  const extend = useMutation(
    orpc.admin.digital.extend.mutationOptions({
      onSuccess: () => {
        toast.success("Access extended");
        onDone();
        onClose();
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Extend access</DialogTitle>
          <DialogDescription>Give this buyer more time or more downloads for {entitlement.productTitle}.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {entitlement.expiresAt ? (
            <div className="grid gap-1.5">
              <label htmlFor="ext-days" className="flex items-center gap-2 text-sm font-medium text-foreground">
                Extra days
                <InfoTip>Added to the current expiry date, or to today if it has already passed.</InfoTip>
              </label>
              <Input id="ext-days" type="number" inputMode="numeric" min={0} max={3650} value={days} onChange={(e) => setDays(Math.max(0, Number(e.target.value) || 0))} />
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <label htmlFor="ext-extra" className="text-sm font-medium text-foreground">
              Extra downloads per file
            </label>
            <Input id="ext-extra" type="number" inputMode="numeric" min={0} max={100} value={extra} onChange={(e) => setExtra(Math.max(0, Number(e.target.value) || 0))} />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={extend.isPending || (days === 0 && extra === 0)} onClick={() => extend.mutate({ id: entitlement.id, ...(days > 0 ? { days } : {}), ...(extra > 0 ? { extraDownloads: extra } : {}) })}>
            {extend.isPending ? "Saving…" : "Extend"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RevokeDialog({ entitlement, onClose, onDone }: { entitlement: DigitalEntitlementRow; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const revoke = useMutation(
    orpc.admin.digital.revoke.mutationOptions({
      onSuccess: () => {
        toast.success("Access revoked");
        onDone();
        onClose();
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Revoke access?</DialogTitle>
          <DialogDescription>The buyer can no longer download {entitlement.productTitle}. A licence key already shown stays with them. You can restore access later. A full refund or a cancelled order revokes access by itself.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <label htmlFor="rev-reason" className="text-sm font-medium text-foreground">
            Reason (kept in the order history)
          </label>
          <Input id="rev-reason" minLength={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" disabled={revoke.isPending || reason.trim().length < 3} onClick={() => revoke.mutate({ id: entitlement.id, reason: reason.trim() })}>
            {revoke.isPending ? "Revoking…" : "Revoke"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
