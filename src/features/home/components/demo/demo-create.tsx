"use client";

import { useId, useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";

import { quickFill, type QuickFillResult } from "@/features/tasks/lib/quick-fill";
import { TaskPriority } from "@/features/tasks/types";
import { Button } from "@/components/ui/button";
import { ESTIMATE_OPTIONS, PRIORITY_LABEL } from "@/lib/story-scales";
import type { DateKey } from "@/lib/dates";

import {
  DEMO_EXAMPLE_IDEAS,
  DEMO_MAX_IDEA,
  DEMO_MAX_STORIES,
  DEMO_MAX_TITLE,
  DEMO_MEMBERS,
  DEMO_PROJECTS,
  DEMO_QUICK_FILL_NOTE,
} from "../../lib/demo-data";
import type { DemoDraft } from "../../lib/demo-store";

interface DemoCreateProps {
  today: DateKey;
  canAdd: boolean;
  onCreate: (draft: DemoDraft) => void;
}

const FIELD = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const PRIORITIES = [TaskPriority.URGENT, TaskPriority.HIGH, TaskPriority.MEDIUM, TaskPriority.LOW, TaskPriority.NONE];

type Filled = Partial<Record<"name" | "projectId" | "assigneeId" | "dueDate" | "priority" | "weight", boolean>>;

/** Which fields Quick fill set, to mark them in the form. */
function filledFrom(result: QuickFillResult): Filled {
  return {
    name: result.title !== null,
    projectId: result.projectId !== null,
    assigneeId: result.assigneeId !== null,
    dueDate: result.dueDate !== null,
    priority: result.priority !== null,
    weight: result.estimate !== null,
  };
}

function FilledMark({ on }: { on?: boolean }) {
  if (!on) return null;
  return <span className="ml-1 rounded bg-[hsl(var(--chart-1)/0.15)] px-1 text-[10px] font-semibold uppercase tracking-wide">Filled</span>;
}

/**
 * Create a story with Auto-fill, demo edition: it runs the app's own Quick
 * fill (rules, no AI) in the browser. Nothing is sent anywhere. Every value
 * the visitor types is shown back as plain text.
 */
export function DemoCreate({ today, canAdd, onCreate }: DemoCreateProps) {
  const id = useId();
  const [idea, setIdea] = useState("");
  const [draft, setDraft] = useState<DemoDraft | null>(null);
  const [filled, setFilled] = useState<Filled>({});
  const [note, setNote] = useState<string | null>(null);
  const ideaRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  const autofill = (text: string) => {
    const trimmed = text.trim().slice(0, DEMO_MAX_IDEA);
    if (!trimmed) {
      setNote("Write an idea first, or pick an example.");
      ideaRef.current?.focus();
      return;
    }
    const result = quickFill({
      idea: trimmed,
      today,
      projects: DEMO_PROJECTS.map((p) => ({ ...p })),
      members: DEMO_MEMBERS.map((m) => ({ ...m })),
    });
    const marks = filledFrom(result);
    setFilled(marks);
    setDraft({
      name: (result.title ?? trimmed).slice(0, DEMO_MAX_TITLE),
      projectId: result.projectId ?? DEMO_PROJECTS[0].id,
      assigneeId: result.assigneeId,
      dueDate: result.dueDate,
      priority: result.priority ?? TaskPriority.NONE,
      weight: result.estimate,
    });
    const found = [marks.dueDate, marks.priority, marks.weight, marks.assigneeId, marks.projectId].filter(Boolean).length;
    setNote(
      found > 0
        ? `Quick fill found ${found} ${found === 1 ? "detail" : "details"} in your text. Check them, then add the story.`
        : "Quick fill found no date, priority, points, person or project in that text. Fill them in yourself.",
    );
    requestAnimationFrame(() => titleRef.current?.focus());
  };

  const cancel = () => {
    setDraft(null);
    setFilled({});
    setNote(null);
    ideaRef.current?.focus();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft || !draft.name.trim() || !canAdd) return;
    onCreate(draft);
    setIdea("");
    setDraft(null);
    setFilled({});
    setNote(null);
    ideaRef.current?.focus();
  };

  const set = <K extends keyof DemoDraft>(key: K, value: DemoDraft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-lg border bg-card p-3 text-card-foreground" data-demo-create>
      <h3 id={`${id}-title`} className="sr-only">
        Create a story
      </h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          autofill(idea);
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <label htmlFor={`${id}-idea`} className="sr-only">
          Your idea
        </label>
        <input
          ref={ideaRef}
          id={`${id}-idea`}
          value={idea}
          maxLength={DEMO_MAX_IDEA}
          onChange={(e) => setIdea(e.target.value)}
          placeholder='Write an idea, for example "Fix login by Friday, urgent"'
          autoComplete="off"
          className={`${FIELD} h-10 flex-1 px-3`}
          disabled={!canAdd}
          aria-describedby={`${id}-help`}
        />
        <Button type="submit" disabled={!canAdd} className="h-10 shrink-0">
          <Sparkles className="mr-1.5 size-4" aria-hidden />
          Auto-fill
        </Button>
      </form>

      <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Example ideas">
        <span className="text-xs text-muted-foreground">Try:</span>
        {DEMO_EXAMPLE_IDEAS.map((example) => (
          <button
            key={example}
            type="button"
            disabled={!canAdd}
            onClick={() => {
              setIdea(example);
              autofill(example);
            }}
            className="max-w-full truncate rounded-full border bg-background px-2.5 py-1 text-xs transition hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {example}
          </button>
        ))}
      </div>

      <p id={`${id}-help`} className="mt-2 text-xs text-muted-foreground">
        {idea.length > DEMO_MAX_IDEA - 40 && (
          <span className="mr-1 font-medium tabular-nums">{idea.length}/{DEMO_MAX_IDEA}.</span>
        )}
        {DEMO_QUICK_FILL_NOTE}
      </p>

      {!canAdd && (
        <p className="mt-2 text-sm font-medium" role="status">
          The demo holds up to {DEMO_MAX_STORIES} stories. Press Reset to start again.
        </p>
      )}

      {note && (
        <p className="mt-2 text-sm" role="status" data-demo-note>
          {note}
        </p>
      )}

      {draft && (
        <form onSubmit={submit} className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="New story" data-demo-draft>
          <div className="sm:col-span-2 lg:col-span-3">
            <label htmlFor={`${id}-name`} className="text-xs font-medium">
              Title <FilledMark on={filled.name} />
            </label>
            <input
              ref={titleRef}
              id={`${id}-name`}
              value={draft.name}
              maxLength={DEMO_MAX_TITLE}
              required
              onChange={(e) => set("name", e.target.value)}
              className={FIELD}
            />
          </div>
          <div>
            <label htmlFor={`${id}-project`} className="text-xs font-medium">
              Project <FilledMark on={filled.projectId} />
            </label>
            <select id={`${id}-project`} value={draft.projectId} onChange={(e) => set("projectId", e.target.value)} className={FIELD}>
              {DEMO_PROJECTS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-assignee`} className="text-xs font-medium">
              Assignee <FilledMark on={filled.assigneeId} />
            </label>
            <select
              id={`${id}-assignee`}
              value={draft.assigneeId ?? ""}
              onChange={(e) => set("assigneeId", e.target.value || null)}
              className={FIELD}
            >
              <option value="">Unassigned</option>
              {DEMO_MEMBERS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.isMe ? `${m.name} (you)` : m.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-due`} className="text-xs font-medium">
              Due date <FilledMark on={filled.dueDate} />
            </label>
            <input
              id={`${id}-due`}
              type="date"
              value={draft.dueDate ?? ""}
              onChange={(e) => set("dueDate", e.target.value || null)}
              className={FIELD}
            />
          </div>
          <div>
            <label htmlFor={`${id}-priority`} className="text-xs font-medium">
              Priority <FilledMark on={filled.priority} />
            </label>
            <select
              id={`${id}-priority`}
              value={draft.priority}
              onChange={(e) => set("priority", e.target.value as TaskPriority)}
              className={FIELD}
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-estimate`} className="text-xs font-medium">
              Estimate <FilledMark on={filled.weight} />
            </label>
            <select
              id={`${id}-estimate`}
              value={draft.weight ?? ""}
              onChange={(e) => set("weight", e.target.value ? Number(e.target.value) : null)}
              className={FIELD}
            >
              <option value="">No estimate</option>
              {ESTIMATE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <Button type="submit" disabled={!canAdd || !draft.name.trim()} className="h-9 flex-1">
              Add to board
            </Button>
            <Button type="button" variant="outline" onClick={cancel} className="h-9" aria-label="Cancel new story">
              <X className="size-4" aria-hidden />
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
