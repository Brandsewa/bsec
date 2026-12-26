import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import type { AbandonedCheckoutItem } from "@bs/contracts";
import { Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Textarea, toast } from "@bs/ui";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";

const STATUS = { queued: "Waiting", sending: "Sending", sent: "Sent", failed: "Failed", skipped: "Not sent" } as const;

/** Write and send one recovery email for one abandoned checkout (ADR-074). Plain text; the cart link is added for you. */
export function RecoveryMessageDialog({ checkout, onClose }: { checkout: AbandonedCheckoutItem; onClose: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [subject, setSubject] = useState("You left something in your cart");
  const [message, setMessage] = useState(`Hello${checkout.customer.name ? ` ${checkout.customer.name}` : ""},\nYour items are still in your cart. Reply to this email if you need help with your order.`);
  const [code, setCode] = useState("");
  const history = useQuery(orpc.admin.abandonedCheckouts.messages.queryOptions({ input: { cartId: checkout.id } }));

  const send = useMutation(
    orpc.admin.abandonedCheckouts.sendMessage.mutationOptions({
      onSuccess: () => {
        toast.success("Your message is on its way");
        void queryClient.invalidateQueries({ queryKey: orpc.admin.abandonedCheckouts.key() });
        onClose();
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send.mutate({ cartId: checkout.id, subject, message, ...(code.trim() ? { discountCode: code.trim() } : {}) });
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send recovery email</DialogTitle>
          <DialogDescription>To {checkout.customer.email}. A button back to their cart and a stop link are added for you.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="grid gap-4">
          <Field id={`${id}-subject`} label="Subject">
            <Input id={`${id}-subject`} value={subject} required maxLength={150} onChange={(e) => setSubject(e.target.value)} />
          </Field>
          <Field id={`${id}-message`} label="Message">
            <Textarea id={`${id}-message`} value={message} required maxLength={1000} rows={5} onChange={(e) => setMessage(e.target.value)} />
          </Field>
          <Field id={`${id}-code`} label="Discount code (optional)" hint="A code from Discounts. It is shown in the email and applied when the cart opens.">
            <Input id={`${id}-code`} value={code} maxLength={60} autoComplete="off" onChange={(e) => setCode(e.target.value)} />
          </Field>

          {history.data?.length ? (
            <div className="grid gap-1.5">
              <h3 className="text-xs font-medium text-muted-foreground">Already written for this checkout</h3>
              <ul className="grid gap-1.5">
                {history.data.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="min-w-0 truncate">
                      {m.kind === "auto" ? "Automatic: " : ""}
                      {m.subject}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
                      {new Date(m.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                      <Badge variant={m.status === "failed" ? "destructive" : "secondary"} title={m.note ?? undefined}>
                        {STATUS[m.status]}
                      </Badge>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={send.isPending}>
              {send.isPending ? "Sending…" : "Send email"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
