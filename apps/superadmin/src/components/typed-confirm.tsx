import { useState, type ReactNode } from "react";
import { ConfirmDialog, Input, Label } from "@bs/ui";

/** A confirmation that also asks for a word to be typed, for actions that reach every store or cannot be undone. */
export function TypedConfirm({
  open,
  onClose,
  title,
  description,
  phrase,
  confirmLabel,
  pending,
  ready = true,
  destructive = true,
  onConfirm,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: ReactNode;
  phrase: string;
  confirmLabel: string;
  pending?: boolean;
  /** Other conditions, such as a reason being filled in. */
  ready?: boolean;
  destructive?: boolean;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const [typed, setTyped] = useState("");
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    setTyped("");
  }
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      destructive={destructive}
      pending={pending ?? false}
      confirmDisabled={typed.trim() !== phrase || !ready}
      onConfirm={onConfirm}
    >
      <div className="grid gap-4">
        {children}
        <div className="grid gap-1.5">
          <Label htmlFor="typed-confirm" className="text-sm font-normal">
            Type <span className="font-mono font-semibold select-all">{phrase}</span> to confirm
          </Label>
          <Input id="typed-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
        </div>
      </div>
    </ConfirmDialog>
  );
}
