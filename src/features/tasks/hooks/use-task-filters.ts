import { parseAsString, parseAsStringEnum, useQueryStates } from "nuqs";

import { TaskPriority, TaskStatus } from "../types";

export const useTaskFilters = () => {
  return useQueryStates({
    projectId: parseAsString,
    status: parseAsStringEnum(Object.values(TaskStatus)),
    assigneeId: parseAsString,
    search: parseAsString,
    dueDate: parseAsString,
    weight: parseAsString,
    priority: parseAsStringEnum(Object.values(TaskPriority)),
  }, {
    // Each filter change is a history entry, so Back undoes it (QA-6).
    history: "push",
  });
};

