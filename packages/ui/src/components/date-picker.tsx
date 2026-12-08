"use client";

import * as React from "react";
import { format, startOfDay } from "date-fns";
import { CalendarDays } from "lucide-react";
import { Button } from "./ui/button.tsx";
import { Calendar } from "./ui/calendar.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover.tsx";
import { cn } from "../lib/cn.ts";

export interface DatePickerProps {
  value?: Date | undefined;
  onChange?: (date: Date | undefined) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /** For a `<label htmlFor>`. */
  id?: string;
  /** First and last day that can be picked. Giving `min` also adds month and year drop-downs. */
  min?: Date;
  max?: Date;
}

/** One calendar for one date; the single-day sibling of `DateRangePicker`, with the same trigger. */
export function DatePicker({ value, onChange, placeholder = "Pick a date", disabled, className, id, min, max }: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const outside = [...(min ? [{ before: startOfDay(min) }] : []), ...(max ? [{ after: startOfDay(max) }] : [])];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger disabled={disabled} render={<Button id={id} type="button" variant="outline" size="sm" className={cn("justify-start font-normal", className)} />}>
        <CalendarDays className="mr-1.5 size-3.5" aria-hidden />
        <span className={value ? "text-foreground" : "text-muted-foreground"}>{value ? format(value, "d MMM yyyy") : placeholder}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar
          mode="single"
          selected={value}
          defaultMonth={value ?? max ?? new Date()}
          onSelect={(next) => {
            onChange?.(next);
            setOpen(false);
          }}
          disabled={outside}
          captionLayout={min ? "dropdown" : "label"}
          {...(min ? { startMonth: min, endMonth: max ?? new Date() } : {})}
          autoFocus
        />
      </PopoverContent>
    </Popover>
  );
}
