import React from "react";

export default function Loading() {
  return (
    <div className="bs-site-w mx-auto px-4 py-8" aria-busy="true">
      <div className="mb-6 h-8 w-40 animate-pulse rounded bg-muted" />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="aspect-square animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
    </div>
  );
}
