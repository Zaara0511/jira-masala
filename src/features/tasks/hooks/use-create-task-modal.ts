import { useQueryStates, parseAsBoolean, parseAsStringEnum } from "nuqs";

import { TaskStatus } from "../types";

/**
 * The "create story" dialog. `open(status)` (a Kanban column's "+") preselects
 * that column's status; plain `open()` and `close()` clear it, so the normal
 * New button never reuses an old status (QA-8).
 */
export const useCreateTaskModal = () => {
  const [{ "create-task": isOpen, "create-task-status": status }, setState] = useQueryStates(
    {
      "create-task": parseAsBoolean.withDefault(false),
      "create-task-status": parseAsStringEnum(Object.values(TaskStatus)),
    },
    { clearOnDefault: true },
  );

  const open = (initialStatus?: TaskStatus) => setState({ "create-task": true, "create-task-status": initialStatus ?? null });
  const close = () => setState({ "create-task": false, "create-task-status": null });
  const setIsOpen = (next: boolean) => (next ? open() : close());

  return {
    isOpen,
    status,
    open,
    close,
    setIsOpen,
  };
};
