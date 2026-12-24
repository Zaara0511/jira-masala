"use client";

import { useEffect, useState } from "react";
import { Search, Loader2, CheckSquare, Folder, MessageSquare } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDebounce } from "react-use";

import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { useGlobalSearch } from "../api/use-global-search";
import { SearchResult } from "../types";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";

export const GlobalSearch = () => {
  const router = useRouter();
  const workspaceId = useWorkspaceId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [active, setActive] = useState(0);
  const [isMac, setIsMac] = useState(true);

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
  }, []);

  useDebounce(
    () => {
      setDebouncedQuery(query);
    },
    300,
    [query]
  );

  const { data: results, isLoading } = useGlobalSearch({
    workspaceId,
    query: debouncedQuery,
  });

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((open) => !open);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  useEffect(() => setActive(0), [results]);

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const count = results?.length ?? 0;
    if (!count) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % count);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + count) % count);
    } else if (e.key === "Enter") {
      e.preventDefault();
      handleSelect(results![active]);
    }
  };

  const handleSelect = (result: SearchResult) => {
    setOpen(false);
    if (result.type === "task") {
      router.push(`/workspaces/${workspaceId}/tasks/${result.id}`);
    } else if (result.type === "project") {
      router.push(`/workspaces/${workspaceId}/projects/${result.id}`);
    } else if (result.type === "comment") {
      router.push(`/workspaces/${workspaceId}/tasks/${result.taskId}`);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search"
        aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
        className="flex items-center gap-x-2 px-3 py-2 rounded-md bg-muted hover:bg-accent text-sm text-muted-foreground w-full max-w-[200px] lg:max-w-[300px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Search className="w-4 h-4" aria-hidden />
        <span className="flex-1 text-left hidden lg:inline">Search...</span>
        <kbd aria-hidden className="hidden lg:inline-flex h-5 items-center gap-1 rounded border bg-background px-1.5 font-mono text-[10px] font-medium text-muted-foreground opacity-100">
          {isMac ? <><span className="text-xs">⌘</span>K</> : "Ctrl K"}
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="p-0 max-w-2xl overflow-hidden shadow-xl" aria-describedby={undefined}>
          <DialogHeader className="border-b px-4 py-3">
            <DialogTitle className="sr-only">Search this workspace</DialogTitle>
            <div className="flex items-center gap-2">
              <Search className="w-5 h-5 text-muted-foreground" aria-hidden />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onInputKeyDown}
                aria-label="Search stories, projects and comments"
                role="combobox"
                aria-expanded={!!results?.length}
                aria-controls="global-search-results"
                aria-activedescendant={results?.length ? `global-search-result-${active}` : undefined}
                placeholder="Search stories, projects, comments..."
                className="border-0 focus-visible:ring-0 focus-visible:ring-offset-0 px-0 shadow-none text-base"
              />
            </div>
          </DialogHeader>

          <ScrollArea className="max-h-[60vh] h-[300px]">
            {isLoading && query.length >= 2 ? (
              <div className="flex items-center justify-center p-8 text-muted-foreground">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : results?.length === 0 && query.length >= 2 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                No results found for &quot;{query}&quot;
              </div>
            ) : !query || query.length < 2 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                Type at least 2 characters to search
              </div>
            ) : (
              <div className="p-2 flex flex-col gap-1" role="listbox" id="global-search-results" aria-label="Search results">
                {results?.map((result: SearchResult, i: number) => (
                  <div
                    key={result.id + i}
                    id={`global-search-result-${i}`}
                    role="option"
                    aria-selected={i === active}
                    onClick={() => handleSelect(result)}
                    onMouseEnter={() => setActive(i)}
                    className={cn("flex items-center gap-3 px-3 py-2 rounded-md cursor-pointer text-sm", i === active && "bg-accent")}
                  >
                    {result.type === "task" && <CheckSquare className="w-4 h-4 text-blue-600" aria-hidden />}
                    {result.type === "project" && <Folder className="w-4 h-4 text-orange-600" aria-hidden />}
                    {result.type === "comment" && <MessageSquare className="w-4 h-4 text-green-600" aria-hidden />}

                    <div className="flex flex-col">
                      <span className="font-medium text-foreground">{result.title}</span>
                      <span className="text-xs text-muted-foreground capitalize">{result.type}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </>
  );
};
