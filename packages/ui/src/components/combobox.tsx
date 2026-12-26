"use client";

import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "../lib/cn.ts";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./ui/command.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover.tsx";

export interface ComboboxOption {
  value: string;
  label: string;
  /** Shown on the closed control when the full label is too long for it. */
  selectedLabel?: string;
}

export interface ComboboxProps {
  options: ComboboxOption[];
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  ariaLabel?: string;
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** How well an option matches what was typed: its start, the start of a word, anywhere, or not at all (0). No loose matches. */
export function matchOption(label: string, typed: string): number {
  const l = fold(label);
  const t = fold(typed);
  if (l.startsWith(t)) return 1;
  const at = l.indexOf(t);
  if (at < 0) return 0;
  return /[\s(+-]/.test(l[at - 1] ?? "") ? 0.8 : 0.5;
}

/** Highlights nothing: no option has this label. */
const NO_HIGHLIGHT = "\u0000";

export function Combobox({
  options,
  value,
  onChange,
  placeholder = "Select an option...",
  searchPlaceholder = "Search...",
  emptyText = "No option found.",
  disabled = false,
  className,
  id,
  ariaLabel,
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const [search, setSearch] = React.useState("");
  // Enter chooses only what the person typed for or moved to, never an option that merely happens to be first.
  const moved = React.useRef(false);
  const changeSearch = (next: string) => {
    moved.current = false;
    setSearch(next);
  };
  const changeOpen = (next: boolean) => {
    changeSearch("");
    setOpen(next);
  };
  // On a slow page typing starts before the search box has the focus; those letters are kept.
  const catchTyping = (e: React.KeyboardEvent) => {
    if (!open || e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing || e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    e.stopPropagation();
    moved.current = false;
    setSearch((s) => s + e.key);
  };

  const selectedOption = options.find((opt) => opt.value === value);

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger
        ref={triggerRef}
        id={id}
        aria-label={ariaLabel}
        disabled={disabled}
        onKeyDown={catchTyping}
        className={cn(
          "flex h-8 w-full items-center justify-between rounded-[var(--radius-button)] border border-[var(--border)] bg-transparent px-3 text-xs text-[var(--foreground)] hover:bg-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
      >
        <span className={cn("truncate", !selectedOption && "text-[var(--muted-foreground)]")}>
          {selectedOption ? (selectedOption.selectedLabel ?? selectedOption.label) : placeholder}
        </span>
        <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
      </PopoverTrigger>
      {/* Opens in place: a list that is still moving can put another option under a quick click. */}
      <PopoverContent className="w-[200px] p-0 data-open:animate-none" align="start" onKeyDown={catchTyping}>
        <Command
          filter={matchOption}
          defaultValue={selectedOption?.label ?? NO_HIGHLIGHT}
          onPointerMove={() => (moved.current = true)}
          onKeyDown={(e) => {
            if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) moved.current = true;
            else if (e.key === "Enter" && !search.trim() && !moved.current) e.preventDefault();
          }}
        >
          <CommandInput placeholder={searchPlaceholder} value={search} onValueChange={changeSearch} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.label}
                  onSelect={() => {
                    onChange?.(option.value === value ? "" : option.value);
                    changeOpen(false);
                    // Return focus to the trigger so keyboard Tab moves cleanly to the next field (1-F10).
                    requestAnimationFrame(() => triggerRef.current?.focus());
                  }}
                  className="text-xs"
                >
                  <Check
                    className={cn(
                      "mr-2 h-3.5 w-3.5",
                      value === option.value ? "opacity-100" : "opacity-0",
                    )}
                  />
                  {option.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
