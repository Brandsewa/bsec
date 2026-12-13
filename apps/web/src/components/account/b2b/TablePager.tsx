"use client";

import React, { useId } from "react";
import { useRouter } from "next/navigation";
import { SimpleSelect } from "@bs/ui";
import { PAGE_SIZES, quietButtonClass, smallControlClass } from "./shared.ts";

/** The footer of a table: rows per page, where you are, and previous and next. */
export function TablePager({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (page: number, pageSize: number) => void }) {
  const id = useId();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-xs">
      <div className="flex items-center gap-2 text-[var(--muted-foreground)]">
        <label htmlFor={id}>Rows per page</label>
        <SimpleSelect id={id} value={String(pageSize)} onChange={(v) => onChange(1, Number(v))} options={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))} className={`${smallControlClass} w-20`} />
      </div>
      <div className="flex items-center gap-2">
        <span aria-live="polite" className="text-[var(--muted-foreground)]">{from}–{Math.min(total, page * pageSize)} of {total}</span>
        <button type="button" className={`${quietButtonClass} ${smallControlClass}`} disabled={page <= 1} onClick={() => onChange(page - 1, pageSize)}>Previous</button>
        <button type="button" className={`${quietButtonClass} ${smallControlClass}`} disabled={page >= pages} onClick={() => onChange(page + 1, pageSize)}>Next</button>
      </div>
    </div>
  );
}

/** The pager for a table the server renders: the page and size live in the address. */
export function RoutePager({ page, pageSize, total, path }: { page: number; pageSize: number; total: number; path: string }) {
  const router = useRouter();
  return <TablePager page={page} pageSize={pageSize} total={total} onChange={(p, size) => router.push(`${path}&page=${p}&size=${size}`, { scroll: false })} />;
}
