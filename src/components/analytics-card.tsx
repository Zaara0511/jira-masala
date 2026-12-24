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

  // The label has a line of its own and may wrap, so it is never cut off on
  // narrow phones (two cards per row at 320 px); below 380 px it keeps room
  // for two lines so the numbers in a row line up. The trend sits by the number.
  return (
    <Card className="shadow-none border-none w-full min-w-0" role="group" aria-label={title}>
      <CardHeader className="gap-1 p-3 sm:p-6">
        <CardDescription className="font-medium">
          <span className="block text-sm leading-snug [overflow-wrap:break-word] max-[379px]:min-h-[2.75em] sm:text-base">{title}</span>
        </CardDescription>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <CardTitle className="text-3xl font-semibold tabular-nums" data-value>{value}</CardTitle>
          <div className="flex shrink-0 items-center gap-x-1" title={trendLabel}>
            {!neutral && <Icon className={cn(color, "size-4")} aria-hidden />}
            <span className={cn(color, "text-sm font-medium sm:text-base")}>
              <span className="sr-only">{trendLabel}: </span>
              {increaseValue}
            </span>
          </div>
        </div>
      </CardHeader>
    </Card>
  );
};
