import { createFileRoute, Link } from "@tanstack/react-router";
import { AuthCardSkeleton, Button } from "@bs/ui";
import { SplitAuthShell } from "../components/split-auth-shell.tsx";
import { emailLinkVerifyUrl } from "../lib/auth.ts";

export const Route = createFileRoute("/magic-link")({
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search["token"] === "string" ? search["token"] : undefined,
    failed: search["failed"] !== undefined || search["error"] !== undefined ? true : undefined,
  }),
  pendingComponent: () => <AuthCardSkeleton />,
  component: MagicLinkPage,
});

/** The e-mailed link lands here. Signing in takes a button press, so a mail scanner cannot use the link up. */
function MagicLinkPage() {
  const { token, failed } = Route.useSearch();
  const usable = Boolean(token) && !failed;
  return (
    <SplitAuthShell
      title={usable ? "Finish signing in" : "This link no longer works"}
      description={usable ? "Press the button to sign in on this device." : "Sign-in links work once and expire after 15 minutes. Ask for a new one."}
    >
      <div className="space-y-4">
        {usable && token ? (
          <Button size="lg" className="h-14 w-full text-base" onClick={() => window.location.assign(emailLinkVerifyUrl(token))}>
            Sign in
          </Button>
        ) : null}
        <Link to="/login" className="block text-center text-sm text-muted-foreground hover:text-foreground hover:underline">
          Back to sign in
        </Link>
      </div>
    </SplitAuthShell>
  );
}
