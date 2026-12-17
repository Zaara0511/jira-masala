import { format } from "date-fns";

import { cn } from "@/lib/utils";
import { dueDateToLocalDate, localDateToKey, relativeDue } from "@/lib/dates";
import { isTerminal } from "@/lib/story-scales";

interface TaskDateProps {
  value: string;
  className?: string;
  /** A finished story is never shown as overdue or urgent; its date is kept. */
  status?: string;
};

/**
 * A story's due date, shown on the right calendar day for every timezone
 * (POT-02), coloured by urgency in calendar days (POT-03), with an explicit
 * "Overdue" marker (BUG-27).
 */
export const TaskDate = ({ value, className, status }: TaskDateProps) => {
  const day = dueDateToLocalDate(value);
  if (!day) return <span className="text-muted-foreground">No due date</span>;

  if (isTerminal(status)) {
    return (
      <div className="text-muted-foreground" title="Completed">
        <span className={cn("truncate", className)}>{format(day, "PPP")}</span>
      </div>
    );
  }

  const rel = relativeDue(value, localDateToKey(new Date()))!;

  // Darker shades keep at least 4.5:1 contrast on white; urgency is also
  // spelled out in text, not shown by colour alone.
  let textColor = "text-muted-foreground";
  if (rel.overdue) {
    textColor = "text-red-700 dark:text-red-400 font-medium";
  } else if (rel.days <= 3) {
    textColor = "text-red-700 dark:text-red-400";
  } else if (rel.days <= 7) {
    textColor = "text-orange-700 dark:text-orange-400";
  } else if (rel.days <= 14) {
    textColor = "text-amber-700 dark:text-amber-400";
  }

  return (
    <div className={textColor} title={rel.label}>
      <span className={cn("truncate", className)}>
        {format(day, "PPP")}
        {rel.overdue && <span className="ml-1">(Overdue)</span>}
        {!rel.overdue && rel.days <= 3 && <span className="ml-1">(Due soon)</span>}
      </span>
    </div>
  );
};
