"use client";

import * as React from "react";
import { format } from "date-fns";
import { Calendar as CalendarIcon, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface DatePickerProps {
  value: Date | undefined;
  onChange: (date: Date) => void;
  className?: string;
  placeholder?: string;
  /** "Dec 24, 2026" instead of "December 24th, 2026", for tight spots such as filter bars. */
  compact?: boolean;
  /** Shows a clear button next to the picker while a date is set (filters only). */
  onClear?: () => void;
  clearLabel?: string;
  /** Set by FormControl so the label, error and focus reach the button. */
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

export const DatePicker = ({
  value,
  onChange,
  className,
  placeholder = "Select date",
  compact = false,
  onClear,
  clearLabel = "Clear date",
  id,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: DatePickerProps) => {
  // QA-9: close after choosing a date; Radix then returns focus to the button.
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const picker = (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          id={id}
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedBy}
          variant="outline"
          size="lg"
          className={cn(
            "w-full min-w-0 max-w-full justify-start text-left font-normal px-3",
            !value && "text-muted-foreground",
            className
          )}
        >
          <CalendarIcon className="mr-2 h-4 w-4 shrink-0" aria-hidden />
          {value ? (
            <span className="min-w-0 truncate" title={format(value, "PPP")}>{format(value, compact ? "MMM d, yyyy" : "PPP")}</span>
          ) : (
            <span className="min-w-0 truncate">{placeholder}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0">
        <Calendar
          mode="single"
          selected={value}
          onSelect={(date) => {
            if (date) onChange(date);
            setOpen(false);
          }}
          autoFocus
        />
      </PopoverContent>
    </Popover>
  );

  if (!onClear) return picker;
  // Same wrapper with or without a date, so the date button keeps its identity
  // (and keyboard focus) when the clear button appears or goes away.
  return (
    <div className="flex min-w-0 items-center gap-1">
      {picker}
      {value && <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" onClick={() => {
          onClear();
          // The clear button goes away; keep keyboard focus on the date button.
          requestAnimationFrame(() => triggerRef.current?.focus());
        }} aria-label={clearLabel}>
        <X className="size-4" aria-hidden />
      </Button>}
    </div>
  );
};

