import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import { useState } from "react";
import { Button, EmptyState, PageContainer, PageHeader, PageSkeleton } from "@bs/ui";
import { DataTable, type Column } from "../../components/data-table/data-table.tsx";
import { Pagination } from "../../components/data-table/pagination.tsx";
import { errorMessage } from "../../lib/errors.ts";
import { orpc, type client } from "../../lib/orpc.ts";

export const Route = createFileRoute("/_store/saved-products")({
  pendingComponent: () => <PageSkeleton />,
  component: SavedProductsPage,
});

type Row = Awaited<ReturnType<typeof client.admin.wishlist.popular>>["items"][number];

const columns: Column<Row>[] = [
  {
    id: "product",
    header: "Product",
    cell: (r) => (
      <Link to="/products/$id" params={{ id: r.productId }} className="font-medium text-foreground hover:underline">
        {r.title}
      </Link>
    ),
  },
  { id: "now", header: "Saved now", className: "text-right tabular-nums", cell: (r) => r.savedNow },
  { id: "recent", header: "Saves, 30 days", className: "text-right tabular-nums", cell: (r) => r.savedLast30Days },
  { id: "bought", header: "Later bought", className: "text-right tabular-nums", cell: (r) => (r.savers ? `${r.buyers} of ${r.savers} (${Math.round((r.buyers / r.savers) * 100)}%)` : "—") },
  { id: "stock", header: "Stock", className: "text-right tabular-nums", cell: (r) => (r.stock === null ? "Not tracked" : r.stock) },
];

export function SavedProductsPage() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const list = useQuery({ ...orpc.admin.wishlist.popular.queryOptions({ input: { page, limit } }), placeholderData: keepPreviousData });

  return (
    <PageContainer size="full">
      <PageHeader title="Saved products" description="What signed-in customers save most, and how often it turns into a sale." />
      <DataTable
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(r) => r.productId}
        isLoading={list.isLoading}
        isFetching={list.isFetching}
        error={list.isError ? { message: errorMessage(list.error), onRetry: () => void list.refetch() } : null}
        empty={<EmptyState icon={Heart} title="Nothing saved yet" description="Turn on the wishlist and saved products will appear here." action={<Button nativeButton={false} render={<Link to="/settings/wishlist" />}>Wishlist settings</Button>} />}
      />
      {(list.data?.total ?? 0) > 0 ? (
        <Pagination
          page={page}
          pageSize={limit}
          total={list.data?.total ?? 0}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setLimit(size);
            setPage(1);
          }}
        />
      ) : null}
    </PageContainer>
  );
}
