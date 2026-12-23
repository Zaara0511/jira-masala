"use client";

import { useCallback } from "react";
import { DragDropContext, Draggable, Droppable, type DraggableStateSnapshot, type DraggingStyle, type DropResult, type NotDraggingStyle } from "@hello-pangea/dnd";
import { ArrowRightLeft } from "lucide-react";

import { TaskStatus } from "@/features/tasks/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { COLUMN_LABEL, DEMO_COLUMNS, column, dependencySummary, type DemoState } from "../../lib/demo-store";
import { COLUMN_CLASS, DemoBoardFrame, DemoColumnHeader } from "../demo-panels";
import { DemoCard } from "../demo-card";

interface DemoBoardProps {
  state: DemoState;
  onMove: (id: string, status: TaskStatus, index: number) => void;
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** With reduced motion, a dropped card lands at once instead of gliding. */
function dropStyle(style: DraggingStyle | NotDraggingStyle | undefined, snapshot: DraggableStateSnapshot) {
  if (!snapshot.isDropAnimating || !reducedMotion()) return style;
  return { ...style, transitionDuration: "0.001s" };
}

/** A "Move to" menu: the same move without dragging (phones, screen readers). */
function MoveMenu({ name, status, onPick }: { name: string; status: TaskStatus; onPick: (status: TaskStatus) => void }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Move ${name}`}
          className="shrink-0 rounded-sm p-0.5 text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowRightLeft className="size-4" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Move to</DropdownMenuLabel>
        {DEMO_COLUMNS.filter((c) => c !== status).map((c) => (
          <DropdownMenuItem key={c} onSelect={() => onPick(c)}>
            {COLUMN_LABEL[c]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The demo board: the same drag-and-drop library and card parts as the
 * real board. Keyboard: focus a card, Space to lift, arrows to move, Space
 * to drop (the library announces each step to screen readers).
 */
export function DemoBoard({ state, onMove }: DemoBoardProps) {
  const onDragEnd = useCallback(
    (result: DropResult) => {
      const { source, destination, draggableId } = result;
      if (!destination) return;
      if (source.droppableId === destination.droppableId && source.index === destination.index) return;
      onMove(draggableId, destination.droppableId as TaskStatus, destination.index);
    },
    [onMove],
  );

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <DemoBoardFrame>
        {DEMO_COLUMNS.map((status) => {
          const stories = column(state, status);
          return (
            <div key={status} className={COLUMN_CLASS} data-kanban-column={status}>
              <DemoColumnHeader status={status} count={stories.length} />
              <Droppable droppableId={status}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={`min-h-[120px] rounded py-1.5 transition-colors motion-reduce:transition-none ${snapshot.isDraggingOver ? "bg-foreground/5" : ""}`}
                  >
                    {stories.map((story, index) => (
                      <Draggable key={story.id} draggableId={story.id} index={index}>
                        {(drag, dragSnapshot) => (
                          <div
                            ref={drag.innerRef}
                            {...drag.draggableProps}
                            {...drag.dragHandleProps}
                            style={dropStyle(drag.draggableProps.style, dragSnapshot)}
                            className="mb-1.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            data-demo-card={story.id}
                          >
                            <DemoCard
                              story={story}
                              dependencies={dependencySummary(state, story)}
                              action={
                                <MoveMenu
                                  name={story.name}
                                  status={story.status}
                                  onPick={(to) => onMove(story.id, to, 0)}
                                />
                              }
                            />
                          </div>
                        )}
                      </Draggable>
                    ))}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
            </div>
          );
        })}
      </DemoBoardFrame>
    </DragDropContext>
  );
}
