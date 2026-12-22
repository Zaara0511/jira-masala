import { FaCaretDown, FaCaretUp } from "react-icons/fa";

import { cn } from "@/lib/utils";
import {
  Card,
  CardHeader,
  CardDescription,
  CardTitle,
} from "@/components/ui/card";

interface AnalyticsCardProps {
  title: string;
  value: number;
  variant: "up" | "down";
  increaseValue: number;
  /**
   * Which direction is good news. Completed stories going up is good;
   * overdue or incomplete stories going up is not. "neutral" for counts
   * where more is neither good nor bad.
   */
  goodDirection?: "up" | "down" | "neutral";
};

/**
 * One dashboard number. `value` is the current all-time count (BUG-07);
 * `increaseValue` compares stories created this month with last month.
 */
export const AnalyticsCard = ({
  title,
  value,
  variant,
  increaseValue,
  goodDirection = "up",
}: AnalyticsCardProps) => {
  const neutral = increaseValue === 0;
  const good = goodDirection !== "neutral" && variant === goodDirection;
  const color = neutral || goodDirection === "neutral"
    ? "text-muted-foreground"
    : good
      ? "text-emerald-700 dark:text-emerald-400"
      : "text-red-700 dark:text-red-400";
  const Icon = variant === "up" ? FaCaretUp : FaCaretDown;
  const trendLabel = `${increaseValue > 0 ? "+" : ""}${increaseValue} created this month vs. last month`;

  return (
    <Card className="shadow-none border-none w-full min-w-0" role="group" aria-label={title}>
      <CardHeader className="p-4 sm:p-6">
        <div className="flex min-w-0 items-center gap-x-2.5">
          <CardDescription className="flex min-w-0 items-center gap-x-2 font-medium overflow-hidden">
            <span className="truncate text-base" title={title}>{title}</span>
          </CardDescription>
          <div className="flex shrink-0 items-center gap-x-1" title={trendLabel}>
            {!neutral && <Icon className={cn(color, "size-4")} aria-hidden />}
            <span className={cn(color, "truncate text-base font-medium")}>
              <span className="sr-only">{trendLabel}: </span>
              {increaseValue}
            </span>
          </div>
        </div>
        <CardTitle className="text-3xl font-semibold tabular-nums" data-value>{value}</CardTitle>
      </CardHeader>
    </Card>
  );
};
