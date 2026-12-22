"use client";

import * as React from "react";
import { format } from "date-fns";
import { Calendar as CalendarIcon } from "lucide-react";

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
};

export const DatePicker = ({ value, onChange, className, placeholder = "Select date", compact = false }: DatePickerProps) => {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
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
          onSelect={(date) => { if (date) onChange(date); }}
          autoFocus
        />
      </PopoverContent>
    </Popover>
  );
};

