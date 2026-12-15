import { format } from "date-fns";

import { cn } from "@/lib/utils";
import { dueDateToLocalDate, localDateToKey, relativeDue } from "@/lib/dates";

interface TaskDateProps {
  value: string;
  className?: string;
};

/**
 * A story's due date, shown on the right calendar day for every timezone
 * (POT-02), coloured by urgency in calendar days (POT-03), with an explicit
 * "Overdue" marker (BUG-27).
 */
export const TaskDate = ({ value, className }: TaskDateProps) => {
  const day = dueDateToLocalDate(value);
  if (!day) return <span className="text-muted-foreground">No due date</span>;

  const rel = relativeDue(value, localDateToKey(new Date()))!;

  let textColor = "text-muted-foreground";
  if (rel.overdue) {
    textColor = "text-red-600 font-medium";
  } else if (rel.days <= 3) {
    textColor = "text-red-500";
  } else if (rel.days <= 7) {
    textColor = "text-orange-500";
  } else if (rel.days <= 14) {
    textColor = "text-yellow-500";
  }

  return (
    <div className={textColor} title={rel.label}>
      <span className={cn("truncate", className)}>
        {format(day, "PPP")}
        {rel.overdue && <span className="ml-1">(Overdue)</span>}
      </span>
    </div>
  );
};
