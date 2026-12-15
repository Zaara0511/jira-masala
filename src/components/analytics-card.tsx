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
};

/**
 * One dashboard number. `value` is the current all-time count (BUG-07);
 * `increaseValue` compares stories created this month with last month.
 */
export const AnalyticsCard = ({
  title,
  value,
  variant,
  increaseValue
}: AnalyticsCardProps) => {
  const neutral = increaseValue === 0;
  const color = neutral ? "text-muted-foreground" : variant === "up" ? "text-emerald-500" : "text-red-500";
  const Icon = variant === "up" ? FaCaretUp : FaCaretDown;
  const trendLabel = `${increaseValue > 0 ? "+" : ""}${increaseValue} created this month vs. last month`;

  return (
    <Card className="shadow-none border-none w-full" role="group" aria-label={title}>
      <CardHeader>
        <div className="flex items-center gap-x-2.5">
          <CardDescription className="flex items-center gap-x-2 font-medium overflow-hidden">
            <span className="truncate text-base">{title}</span>
          </CardDescription>
          <div className="flex items-center gap-x-1" title={trendLabel}>
            {!neutral && <Icon className={cn(color, "size-4")} aria-hidden />}
            <span className={cn(color, "truncate text-base font-medium")}>
              <span className="sr-only">{trendLabel}: </span>
              {increaseValue}
            </span>
          </div>
        </div>
        <CardTitle className="3xl font-semibold" data-value>{value}</CardTitle>
      </CardHeader>
    </Card>
  );
};
