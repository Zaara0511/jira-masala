import { ProjectAnalyticsResponseType } from "@/features/projects/api/use-get-project-analytics";

import { AnalyticsCard } from "./analytics-card";
import { DottedSeparator } from "./dotted-separator";

/**
 * The five headline numbers. They wrap onto more rows on narrow screens
 * instead of scrolling sideways, so the last card is never cut off.
 */
export const Analytics = ({ data }: ProjectAnalyticsResponseType) => {
  const cards: Array<{ title: string; value: number; diff: number; good: "up" | "down" | "neutral" }> = [
    { title: "Total stories", value: data.taskCount, diff: data.taskDifference, good: "neutral" },
    { title: "Assigned Stories", value: data.assignedTaskCount, diff: data.assignedTaskDifference, good: "neutral" },
    { title: "Completed Stories", value: data.completedTaskCount, diff: data.completedTaskDifference, good: "up" },
    { title: "Overdue Stories", value: data.overdueTaskCount, diff: data.overdueTaskDifference, good: "down" },
    { title: "Incomplete Stories", value: data.incompleteTaskCount, diff: data.incompleteTaskDifference, good: "down" },
  ];

  return (
    <div data-stat-strip className="grid w-full shrink-0 grid-cols-2 rounded-lg border sm:grid-cols-3 xl:grid-cols-5">
      {cards.map((card, i) => (
        <div key={card.title} className="flex min-w-0 items-stretch">
          <AnalyticsCard
            title={card.title}
            value={card.value}
            variant={card.diff > 0 ? "up" : "down"}
            increaseValue={card.diff}
            goodDirection={card.good}
          />
          {i < cards.length - 1 && <DottedSeparator direction="vertical" className="hidden xl:flex" />}
        </div>
      ))}
    </div>
  );
};
