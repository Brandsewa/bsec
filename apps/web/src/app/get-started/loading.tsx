import { AuthCardSkeleton } from "@bs/ui";

/** Route skeleton for the account-first signup page so nothing shifts when it hydrates. */
export default function GetStartedLoading() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <AuthCardSkeleton />
    </div>
  );
}
