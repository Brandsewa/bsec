import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, FieldDescription, FieldLabel, Input, toast } from "@bs/ui";
import { client } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";

/**
 * "Change email" for the signed-in admin. Two steps: a code goes to the new address, then the code moves the sign-in email.
 * Everyone can change their own; the store owner is not involved.
 */
export function ChangeEmailButton({ hasPassword }: { hasPassword: boolean }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"details" | "code">("details");
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [oldCode, setOldCode] = useState("");
  const [oldEmail, setOldEmail] = useState("");

  function close(next: boolean) {
    setOpen(next);
    if (!next) {
      setStep("details");
      setNewEmail("");
      setPassword("");
      setCode("");
      setOldCode("");
    }
  }

  const request = useMutation({
    mutationFn: () => client.admin.account.requestEmailChange({ newEmail: newEmail.trim(), ...(hasPassword ? { currentPassword: password } : {}) }),
    onSuccess: (res) => {
      setNewEmail(res.newEmail);
      setOldEmail(res.oldEmail);
      setStep("code");
      toast.success("We sent a code to each address.");
    },
    onError: (e: unknown) => toast.error(errorMessage(e)),
  });
  const confirm = useMutation({
    mutationFn: () => client.admin.account.confirmEmailChange({ code: code.trim(), oldCode: oldCode.trim() }),
    onSuccess: async (res) => {
      toast.success(`Your sign-in email is now ${res.email}. Your other devices were signed out.`);
      close(false);
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["admin", "account"] }), queryClient.invalidateQueries({ queryKey: ["me"] })]);
    },
    onError: (e: unknown) => toast.error(errorMessage(e)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    // This dialog sits inside the profile form in the React tree: stop the submit reaching it.
    e.stopPropagation();
    if (step === "details") {
      if (!request.isPending) request.mutate();
    } else if (!confirm.isPending) confirm.mutate();
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Change email
      </Button>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{step === "details" ? "Change your sign-in email" : "Enter the code"}</DialogTitle>
            <DialogDescription>
              {step === "details"
                ? "We send a 6-digit code to the new address and another to your current one, so we know both are yours. The change happens when you enter both."
                : `We sent a 6-digit code to ${newEmail} and another to ${oldEmail}. Both work for 15 minutes.`}
            </DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={submit}>
            {step === "details" ? (
              <>
                <Field>
                  <FieldLabel htmlFor="new-email">New email</FieldLabel>
                  <Input id="new-email" type="email" required autoComplete="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
                </Field>
                {hasPassword ? (
                  <Field>
                    <FieldLabel htmlFor="email-change-password">Current password</FieldLabel>
                    <Input id="email-change-password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                    <FieldDescription>We ask again because this is how you sign in.</FieldDescription>
                  </Field>
                ) : null}
              </>
            ) : (
              <>
                <Field>
                  <FieldLabel htmlFor="email-change-code">Code sent to {newEmail}</FieldLabel>
                  <Input id="email-change-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="email-change-old-code">Code sent to {oldEmail}</FieldLabel>
                  <Input id="email-change-old-code" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" maxLength={6} required value={oldCode} onChange={(e) => setOldCode(e.target.value.replace(/\D/g, ""))} />
                  <FieldDescription>Lost access to this address? Ask Brand Sewa support to help.</FieldDescription>
                </Field>
              </>
            )}
            <DialogFooter>
              {step === "code" ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => setStep("details")}>
                  Use a different email
                </Button>
              ) : null}
              <Button type="button" variant="outline" size="sm" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={request.isPending || confirm.isPending || (step === "code" && (code.length !== 6 || oldCode.length !== 6))}>
                {step === "details" ? "Send code" : "Change email"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
