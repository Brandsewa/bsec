import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { AuthCardSkeleton, Button, Field, FieldError, FieldGroup } from "@bs/ui";
import { FloatingInput } from "../components/floating-input.tsx";
import { SplitAuthShell } from "../components/split-auth-shell.tsx";
import { requestPasswordReset } from "../lib/auth.ts";

export const Route = createFileRoute("/forgot-password")({
  pendingComponent: () => <AuthCardSkeleton />,
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setError(null);

    const res = await requestPasswordReset(email.trim());
    setBusy(false);
    if (!res.ok && res.retryAfter) {
      setError(res.message);
      return;
    }
    setSubmitted(true);
  }

  return (
    <SplitAuthShell
      centered
      icon={<KeyRound className="size-5" aria-hidden />}
      title={submitted ? "Check your email" : "Reset your password"}
      description={
        submitted
          ? `If an account exists for ${email}, we have sent a link to reset your password. The link will expire in 1 hour.`
          : "Enter the email you sign in with and we will send you a link to choose a new password."
      }
    >
      {submitted ? (
        <div className="flex justify-center text-sm">
          <Link to="/login" className="rounded-sm text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-5">
          <FieldGroup>
            <Field>
              <FloatingInput id="email" label="Email" type="email" autoComplete="username" required value={email} onChange={setEmail} />
            </Field>
            {error ? <FieldError>{error}</FieldError> : null}
            <Button type="submit" size="lg" className="h-10 w-full" disabled={busy || !email} loading={busy}>
              {busy ? "Sending link…" : "Send reset link"}
            </Button>
            <div className="flex justify-center">
              <Link to="/login" className="rounded-sm text-[13px] text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
                Back to sign in
              </Link>
            </div>
          </FieldGroup>
        </form>
      )}
    </SplitAuthShell>
  );
}
