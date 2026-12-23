import type { ReactNode } from "react";
import { AlertTriangle, SearchX } from "lucide-react";
import { Button, EmptyState, PageContainer, PageSkeleton } from "@bs/ui";
import { messageOf } from "../lib/errors.ts";

const isMissing = (err: unknown): boolean => {
  const e = err as { code?: unknown; status?: unknown } | null;
  return e?.code === "NOT_FOUND" || e?.status === 404 || /not found/i.test(messageOf(err, ""));
};

/** A failed load inside a page: what happened, and a way to try again. */
export function LoadError({ error, onRetry, what = "this" }: { error: unknown; onRetry: () => void; what?: string }) {
  return (
    <div role="alert">
      <EmptyState
        icon={AlertTriangle}
        title={`Could not load ${what}`}
        description={messageOf(error, "Check your connection and try again.")}
        action={
          <Button size="sm" variant="outline" className="bg-card" onClick={onRetry}>
            Try again
          </Button>
        }
      />
    </div>
  );
}

interface QueryLike<T> {
  data: T | undefined;
  error: unknown;
  refetch: () => unknown;
}

/** A page that needs one query: its loading shape, "not found", "could not load", or the content. Never an endless loading screen. */
export function PageState<T>({ query, what, missing, skeleton, children }: { query: QueryLike<T>; what: string; missing?: { title: string; action: ReactNode }; skeleton?: ReactNode; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return children(query.data);
  if (!query.error) return skeleton ?? <PageSkeleton />;
  return (
    <PageContainer>
      {missing && isMissing(query.error) ? <EmptyState icon={SearchX} title={missing.title} description="It may have been removed, or the link is wrong." action={missing.action} /> : <LoadError error={query.error} what={what} onRetry={() => void query.refetch()} />}
    </PageContainer>
  );
}
