import Link from "next/link";

export default function ChangelogNotFound() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-20 text-center">
      <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">404</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-foreground">Update not found</h1>
      <p className="mt-3 text-base text-muted-foreground">This update may have been removed or is not published yet.</p>
      <p className="mt-6">
        <Link href="/changelog" className="inline-flex h-10 items-center rounded-md border border-border px-4 text-sm font-medium text-foreground hover:bg-muted">
          All updates
        </Link>
      </p>
    </div>
  );
}
