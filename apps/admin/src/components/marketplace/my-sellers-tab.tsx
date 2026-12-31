import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, ConfirmDialog, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSection, TableSkeleton, toast } from "@bs/ui";
import { client, orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { useAccess } from "../../lib/use-can.ts";
import { MEMBERSHIP_LABEL, MODE_LABEL, sellerCode } from "./labels.ts";

export function MySellersTab() {
  const query = useQuery(orpc.admin.marketplace.mySellers.queryOptions());
  const queryClient = useQueryClient();
  const { can } = useAccess();
  const [leaving, setLeaving] = useState<string | null>(null);
  const leave = useMutation({
    mutationFn: (sellerId: string) => client.admin.marketplace.leave({ sellerId }),
    onSuccess: () => {
      setLeaving(null);
      toast.success("You left this seller");
      void queryClient.invalidateQueries({ queryKey: orpc.admin.marketplace.key() });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (query.isPending) return <TableSkeleton rows={3} columns={4} />;
  if (query.isError) return <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>;
  return (
    <>
    <TableSection title="Sellers you buy from">
      {query.data.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">None yet. Find a product and join its seller.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Seller</TableHead>
              <TableHead>Way</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Order</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.data.map((s) => (
              <TableRow key={s.sellerId}>
                <TableCell>
                  {s.listed ? (
                    <Link to="/apps/marketplace/$sellerId" params={{ sellerId: s.sellerId }} className="font-medium underline">{s.sellerName}</Link>
                  ) : (
                    <span className="font-medium">{s.sellerName}</span>
                  )}
                  {s.listed ? <span className="ml-2 text-muted-foreground">{sellerCode(s.storeNumber)}</span> : null}
                </TableCell>
                <TableCell>{MODE_LABEL[s.mode]}</TableCell>
                <TableCell>{MEMBERSHIP_LABEL[s.status]}</TableCell>
                <TableCell className="text-right">
                  {!s.listed && can("products.write") ? (
                    // Their profile page is gone, so leaving is offered here.
                    <Button size="sm" variant="outline" onClick={() => setLeaving(s.sellerId)}>Leave</Button>
                  ) : s.storeUrl ? (
                    <a href={s.storeUrl} target="_blank" rel="noopener noreferrer" className="underline">Open seller's store</a>
                  ) : (
                    <span className="text-muted-foreground">Not yet</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </TableSection>
    <ConfirmDialog
      open={leaving !== null}
      onOpenChange={(open) => (open ? undefined : setLeaving(null))}
      title="Leave this seller?"
      description="You lose their trade prices."
      confirmLabel="Leave"
      destructive
      pending={leave.isPending}
      onConfirm={() => (leaving ? leave.mutate(leaving) : undefined)}
    />
    </>
  );
}
