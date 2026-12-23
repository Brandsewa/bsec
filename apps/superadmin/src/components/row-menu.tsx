import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@bs/ui";

export interface RowAction {
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  destructive?: boolean;
  disabled?: boolean;
  /** Draws a line above this item. */
  separated?: boolean;
}

/** The "..." menu at the end of a row. Falsy entries are skipped, so a page can write `isAdmin && {...}`. */
export function RowMenu({ label, actions }: { label: string; actions: (RowAction | false | null | undefined)[] }) {
  const items = actions.filter((a): a is RowAction => Boolean(a));
  if (items.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${label}`} />}>
        <MoreHorizontal aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        {items.flatMap((a) => {
          const Icon = a.icon;
          return [
            a.separated ? <DropdownMenuSeparator key={`${a.label}-line`} /> : null,
            <DropdownMenuItem key={a.label} onClick={a.onSelect} disabled={a.disabled ?? false} {...(a.destructive ? { variant: "destructive" as const } : {})}>
              {Icon ? <Icon className="mr-2 size-3.5" aria-hidden /> : null}
              {a.label}
            </DropdownMenuItem>,
          ];
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
