import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSection, TableSkeleton } from "@bs/ui";
import { orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { MEMBERSHIP_LABEL, MODE_LABEL, sellerCode } from "./labels.ts";

export function MySellersTab() {
  const query = useQuery(orpc.admin.marketplace.mySellers.queryOptions());
  if (query.isPending) return <TableSkeleton rows={3} columns={4} />;
  if (query.isError) return <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>;
  return (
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
                  <Link to="/apps/marketplace/$sellerId" params={{ sellerId: s.sellerId }} className="font-medium underline">{s.sellerName}</Link>
                  <span className="ml-2 text-muted-foreground">{sellerCode(s.storeNumber)}</span>
                </TableCell>
                <TableCell>{MODE_LABEL[s.mode]}</TableCell>
                <TableCell>{MEMBERSHIP_LABEL[s.status]}</TableCell>
                <TableCell className="text-right">
                  {s.storeUrl ? <a href={s.storeUrl} target="_blank" rel="noopener noreferrer" className="underline">Open seller's store</a> : <span className="text-muted-foreground">Not yet</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </TableSection>
  );
}
