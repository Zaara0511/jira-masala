"use client";

import { useEffect, useId, useState } from "react";
import { Loader2, Plus, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useGetTasks } from "@/features/tasks/api/use-get-tasks";
import { cn, snakeCaseToTitleCase } from "@/lib/utils";

interface StoryPickerProps {
  workspaceId: string;
  /** Stories that cannot be picked (the story itself, already-linked ones). */
  exclude: string[];
  label: string;
  onPick: (story: { id: string; name: string }) => void;
  disabled?: boolean;
}

/**
 * Search the workspace's stories on the server (paged, 8 results) and pick
 * one. Keyboard: type, arrows to move, Enter to pick, Escape to close.
 */
export const StoryPicker = ({ workspaceId, exclude, label, onPick, disabled }: StoryPickerProps) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();

  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const { data, isFetching } = useGetTasks({
    workspaceId,
    search: query.length >= 2 ? query : undefined,
    limit: 8,
    enabled: open,
  });
  const results = (data?.documents ?? []).filter((t) => !exclude.includes(t.$id));

  useEffect(() => setActive(0), [query]);

  const pick = (story: { $id: string; name: string }) => {
    onPick({ id: story.$id, name: story.name });
    setOpen(false);
    setText("");
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="outline" disabled={disabled}>
          <Plus className="mr-1.5 size-3.5" aria-hidden />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-2" align="start">
        <div className="flex items-center gap-2 px-1">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <Input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search stories…"
            aria-label={`${label}: search stories`}
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls={listId}
            aria-activedescendant={results.length ? `${listId}-${active}` : undefined}
            className="h-8 border-0 px-0 shadow-none focus-visible:ring-0"
            onKeyDown={(e) => {
              if (!results.length) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => (i + 1) % results.length);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => (i - 1 + results.length) % results.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                pick(results[active]);
              }
            }}
          />
          {isFetching && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Searching" />}
        </div>
        <div role="listbox" id={listId} aria-label="Stories" className="mt-2 max-h-64 overflow-y-auto">
          {results.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">
              {query.length >= 2 || !query ? (isFetching ? "Searching…" : "No matching stories.") : "Type at least 2 characters."}
            </p>
          ) : (
            results.map((story, i) => (
              <div
                key={story.$id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(story)}
                className={cn("flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm", i === active && "bg-accent")}
              >
                <span className="truncate">{story.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{snakeCaseToTitleCase(story.status)}</span>
              </div>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};
