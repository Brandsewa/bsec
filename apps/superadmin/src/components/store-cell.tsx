import type { MouseEvent } from "react";
import { Link } from "@tanstack/react-router";

const stop = (e: MouseEvent) => e.stopPropagation();

/** A store's name, linked to its page, with a second line. Used in every table that lists stores. */
export function StoreCell({ id, name, sub, tab }: { id: string | null | undefined; name: string | null | undefined; sub?: string | null | undefined; tab?: string }) {
  if (!name && !id) return <span className="text-muted-foreground">–</span>;
  return (
    <div className="min-w-0">
      {id ? (
        <Link to={"/stores/$id" as never} params={{ id } as never} {...(tab ? { search: { tab } as never } : {})} onClick={stop} className="inline-flex min-h-6 items-center font-medium text-foreground hover:underline">
          {name ?? "Deleted store"}
        </Link>
      ) : (
        <span className="font-medium text-foreground">{name}</span>
      )}
      {sub ? <div className="truncate text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}
