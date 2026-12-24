import React, { useCallback, useEffect, useRef, useState } from "react";
import { celebrateStoryDone } from "@/components/themes/celebrate";
import { holdInteraction } from "@/lib/interaction-lock";
import {
  DragDropContext,
  Droppable,
  Draggable,
  type DropResult,
} from "@hello-pangea/dnd";

import { sortColumn, visibleAnchors } from "@/lib/positions";

import type { MoveTaskInput } from "../api/use-move-task";
import { KanbanCard } from "./kanban-card";
import { KanbanColumnHeader } from "./kanban-column-header";

import { Task, TaskStatus } from "../types";

const boards: TaskStatus[] = [
  TaskStatus.BACKLOG,
  TaskStatus.TODO,
  TaskStatus.IN_PROGRESS,
  TaskStatus.IN_REVIEW,
  TaskStatus.DONE,
];

type TasksState = {
  [key in TaskStatus]: Task[];
};

interface DataKanbanProps {
  data: Task[];
  /** Save a move; call `rollback` to put the card back if saving fails. */
  onMove: (move: MoveTaskInput, options: { rollback: () => void }) => void;
};

/** Stories grouped by status, in saved order (position, then id for older duplicates). */
function groupByStatus(data: Task[]): TasksState {
  const grouped: TasksState = {
    [TaskStatus.BACKLOG]: [],
    [TaskStatus.TODO]: [],
    [TaskStatus.IN_PROGRESS]: [],
    [TaskStatus.IN_REVIEW]: [],
    [TaskStatus.DONE]: [],
  };
  data.forEach((task) => grouped[task.status]?.push(task));
  (Object.keys(grouped) as TaskStatus[]).forEach((status) => {
    grouped[status] = sortColumn(grouped[status]);
  });
  return grouped;
}

export const DataKanban = ({
  data,
  onMove,
}: DataKanbanProps) => {
  const [tasks, setTasks] = useState<TasksState>(() => groupByStatus(data));
  // The latest board, read synchronously when a drag ends (QA-5).
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;

  useEffect(() => {
    setTasks(groupByStatus(data));
  }, [data]);

  // BUG-28: moving a card out of the tallest column makes the page shorter;
  // when the user is scrolled near the bottom the browser then clamps the
  // scroll position and the page "jumps". Once a drag starts, the board keeps
  // at least the height it had, so the page never shrinks under the user.
  const boardRef = useRef<HTMLDivElement>(null);
  const [lockedHeight, setLockedHeight] = useState<number | undefined>();
  // Live updates never refresh the board while a card is being dragged.
  const releaseDragRef = useRef<(() => void) | null>(null);
  const releaseDrag = useCallback(() => {
    releaseDragRef.current?.();
    releaseDragRef.current = null;
  }, []);
  useEffect(() => releaseDrag, [releaseDrag]);
  // Measured in onBeforeCapture, i.e. before the card is lifted out of its
  // column (afterwards the column is already shorter by the card's margin).
  const onBeforeCapture = useCallback(() => {
    releaseDrag();
    releaseDragRef.current = holdInteraction();
    const height = boardRef.current?.offsetHeight;
    if (height) setLockedHeight((prev) => Math.max(prev ?? 0, height));
  }, [releaseDrag]);
  // A different set of stories (filters, another project) releases the lock.
  const storyCount = data.length;
  useEffect(() => {
    setLockedHeight(undefined);
  }, [storyCount]);

  // QA-5: work out the next board and what to save first, then update the
  // screen and save. (The payload used to be filled inside the setTasks
  // updater, which React may run later, so the save could be empty.)
  // QA-4: only the moved card is sent, with its visible neighbours; the
  // server places it against the whole column, hidden cards included.
  const onDragEnd = useCallback((result: DropResult) => {
    releaseDrag();
    const { source, destination, draggableId } = result;
    if (!destination) return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) return;

    const sourceStatus = source.droppableId as TaskStatus;
    const destStatus = destination.droppableId as TaskStatus;
    const previous = tasksRef.current;

    const sourceColumn = [...previous[sourceStatus]];
    const [movedTask] = sourceColumn.splice(source.index, 1);
    if (!movedTask || movedTask.$id !== draggableId) return;

    const destColumn = sourceStatus === destStatus ? sourceColumn : [...previous[destStatus]];
    destColumn.splice(destination.index, 0, { ...movedTask, status: destStatus });
    const next: TasksState = { ...previous, [sourceStatus]: sourceColumn, [destStatus]: destColumn };

    setTasks(next);
    onMove(
      { taskId: movedTask.$id, status: destStatus, ...visibleAnchors(destColumn, destination.index) },
      { rollback: () => setTasks(previous) },
    );
    // Purely visual: a themed moment when a story lands in Done.
    if (destStatus === TaskStatus.DONE && sourceStatus !== TaskStatus.DONE) celebrateStoryDone();
  }, [onMove, releaseDrag]);

  return (
    <DragDropContext onBeforeCapture={onBeforeCapture} onDragEnd={onDragEnd}>
      {/* relative: absolutely positioned children (screen-reader labels) stay inside the scroller instead of widening the page. */}
      <div ref={boardRef} className="relative flex overflow-x-auto" style={{ minHeight: lockedHeight }}>
        {boards.map((board) => {
          return (
            <div key={board} data-kanban-column={board} className="flex-1 mx-2 bg-muted p-1.5 rounded-md min-w-[200px]">
              <KanbanColumnHeader
                board={board}
                taskCount={tasks[board].length}
              />
              <Droppable droppableId={board}>
                {(provided) => (
                  <div
                    {...provided.droppableProps}
                    ref={provided.innerRef}
                    className="min-h-[200px] py-1.5"
                  >
                    {tasks[board].map((task, index) => (
                      <Draggable
                        key={task.$id}
                        draggableId={task.$id}
                        index={index}
                      >
                        {(provided) => (
                          <div
                            ref={provided.innerRef}
                            {...provided.draggableProps}
                            {...provided.dragHandleProps}
                          >
                            <KanbanCard task={task} />
                          </div>
                        )}
                      </Draggable>
                    ))}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
            </div>
          )
        })}
      </div>
    </DragDropContext>
  );
};
