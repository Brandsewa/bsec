"use client";

import { useEffect, useRef } from "react";

/**
 * Pick several from a list: a disclosure holding native checkboxes, so keyboard, screen readers and the form's own
 * data work without a custom listbox. Closes on Escape and on a press outside.
 */
export function MultiSelectField({
  name,
  label,
  choices,
  selected,
  onChange,
  fieldClassName,
}: {
  name: string;
  label: string;
  choices: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  fieldClassName: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  return (
    <details
      ref={ref}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !ref.current?.open) return;
        ref.current.open = false;
        ref.current.querySelector("summary")?.focus();
      }}
    >
      <summary className={`${fieldClassName} relative flex cursor-pointer list-none items-end justify-between gap-2 pr-8 [&::-webkit-details-marker]:hidden`}>
        <span className="absolute left-3 top-1.5 text-[11px] text-muted-foreground">{label}</span>
        <span className="min-w-0 flex-1 truncate">{selected.length ? selected.join(", ") : "Select one or more"}</span>
        <svg className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <fieldset className="bs-multi-menu absolute inset-x-0 top-full z-20 m-0 mt-1 max-h-80 min-w-0 overflow-y-auto rounded-xl bg-white p-1 text-left text-sm text-slate-900 shadow-lg">
        <legend className="sr-only">{label}</legend>
        {choices.map((choice) => (
          <label key={choice} className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1 hover:bg-slate-100">
            <input
              type="checkbox"
              name={name}
              value={choice}
              checked={selected.includes(choice)}
              onChange={(e) => onChange(e.target.checked ? choices.filter((c) => c === choice || selected.includes(c)) : selected.filter((c) => c !== choice))}
              className="size-3.5 shrink-0 accent-primary"
            />
            {choice}
          </label>
        ))}
      </fieldset>
    </details>
  );
}
