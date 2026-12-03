import { ModalDialog } from "@bs/blocks/native-dialog";
import { useId } from "react";
import { modKeyLabel, type ShortcutCommand } from "./logic.ts";

export interface ShortcutHelpProps {
  open: boolean;
  onClose: () => void;
  commands: readonly ShortcutCommand[];
  singleKey: boolean;
  onSingleKeyChange: (on: boolean) => void;
}

export function ShortcutHelp({ open, onClose, commands, singleKey, onSingleKeyChange }: ShortcutHelpProps) {
  const titleId = useId();
  const mod = modKeyLabel();
  const rows: [string, string][] = [
    [`${mod} K`, "Open or close search"],
    ["/", "Open search"],
    ["?", "This list"],
    [`${mod} B`, "Show or hide the sidebar"],
    ...commands.filter((c) => c.shortcut).map((c): [string, string] => [(c.shortcut ?? []).join(" then ").toUpperCase(), c.group === "Go to" ? `Go to ${c.title}` : c.title]),
  ];
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      className="m-auto max-h-[80dvh] w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-border-soft bg-popover p-4 text-popover-foreground shadow-xl overscroll-contain backdrop:bg-black/40 backdrop:overflow-hidden backdrop:overscroll-contain"
    >
      <h2 id={titleId} className="text-sm font-semibold">
        Keyboard shortcuts
      </h2>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={singleKey} onChange={(e) => onSingleKeyChange(e.target.checked)} />
        Single-key shortcuts
      </label>
      <dl className="mt-3 divide-y divide-border-soft text-sm">
        {rows.map(([keys, label]) => (
          <div key={keys} className="flex justify-between gap-4 py-1.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>
              <kbd className="font-mono text-xs">{keys}</kbd>
            </dd>
          </div>
        ))}
      </dl>
      <button type="button" onClick={onClose} className="mt-4 rounded-md border border-border-soft px-3 py-1.5 text-sm hover:bg-muted">
        Close
      </button>
    </ModalDialog>
  );
}
