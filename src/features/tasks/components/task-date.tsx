import { cn } from "@/lib/utils";
import { fullDay, shortDay } from "@/lib/due-format";
import { dueDateToLocalDate, localDateToKey, relativeDue } from "@/lib/dates";
import { isTerminal } from "@/lib/story-scales";

interface TaskDateProps {
  value: string;
  className?: string;
  /** A finished story is never shown as overdue or urgent; its date is kept. */
  status?: string;
  /**
   * "Dec 24 · Due soon" (the year only when it isn't this year) for cards and
   * tables; the full date stays in the tooltip and for screen readers.
   */
  short?: boolean;
};

/**
 * A story's due date, shown on the right calendar day for every timezone
 * (POT-02), coloured by urgency in calendar days (POT-03), with an explicit
 * "Overdue" marker (BUG-27).
 */
export const TaskDate = ({ value, className, status, short = false }: TaskDateProps) => {
  const day = dueDateToLocalDate(value);
  if (!day) return <span className="text-muted-foreground">No due date</span>;

  const full = fullDay(day);
  const dayText = short ? shortDay(day) : full;

  if (isTerminal(status)) {
    return (
      <div className="min-w-0 text-muted-foreground" title={`${full} · Completed`} data-due="done">
        <span className={cn("block truncate", className)}>
          {short ? (
            <>
              <span aria-hidden>{dayText}</span>
              <span className="sr-only">{full}, completed</span>
            </>
          ) : full}
        </span>
      </div>
    );
  }

  const rel = relativeDue(value, localDateToKey(new Date()))!;

  // Darker shades keep at least 4.5:1 contrast on white; urgency is also
  // spelled out in text, not shown by colour alone.
  let textColor = "text-muted-foreground";
  let due = "later";
  if (rel.overdue) {
    textColor = "text-red-700 dark:text-red-400 font-medium";
    due = "overdue";
  } else if (rel.days <= 3) {
    textColor = "text-red-700 dark:text-red-400";
    due = "soon";
  } else if (rel.days <= 7) {
    textColor = "text-orange-700 dark:text-orange-400";
    due = "week";
  } else if (rel.days <= 14) {
    textColor = "text-amber-700 dark:text-amber-400";
    due = "fortnight";
  }

  const marker = rel.overdue ? "Overdue" : rel.days <= 3 ? "Due soon" : null;

  if (short) {
    const spoken = `${full}${marker ? `, ${marker.toLowerCase()}` : ""} (${rel.label.toLowerCase()})`;
    return (
      <div className={cn("min-w-0", textColor)} title={`${full}${marker ? ` · ${marker}` : ""} · ${rel.label}`} data-due={due}>
        <span className={cn("block truncate", className)}>
          <span aria-hidden>{dayText}{marker && ` · ${marker}`}</span>
          <span className="sr-only">{spoken}</span>
        </span>
      </div>
    );
  }

  return (
    <div className={cn("min-w-0", textColor)} title={rel.label} data-due={due}>
      <span className={cn("block truncate", className)}>
        {full}
        {rel.overdue && <span className="ml-1">(Overdue)</span>}
        {!rel.overdue && rel.days <= 3 && <span className="ml-1">(Due soon)</span>}
      </span>
    </div>
  );
};
