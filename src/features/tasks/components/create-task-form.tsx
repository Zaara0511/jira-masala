"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { MemberAvatar } from "@/features/members/components/member-avatar";
import { ProjectAvatar } from "@/features/projects/components/project-avatar";
import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/date-picker";
import { DottedSeparator } from "@/components/dotted-separator";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import { TaskStatus } from "../types";
import { taskFormSchema, type TaskFormInput, type TaskFormValues } from "../schemas";
import { dateKeyToLocalDate, localDateToKey } from "@/lib/dates";
import { useCreateTask } from "../api/use-create-task";

interface CreateTaskFormProps {
  onCancel?: () => void;
  /** After the story is saved; defaults to onCancel. */
  onCreated?: () => void;
  /** Whether closing now would lose anything (the dialog asks first). */
  onContentChange?: (hasContent: boolean) => void;
  projectOptions: { id: string, name: string, imageUrl: string }[];
  memberOptions: { id: string, name: string, designation?: string }[];
  defaultProjectId?: string | null;
  /** Preselected status, e.g. from a Kanban column's "+" (QA-8). */
  defaultStatus?: TaskStatus;
};

import { Loader2, Sparkles, X } from "lucide-react";
import { useState, useEffect, useRef, useCallback } from "react";
import { StoryPicker } from "@/features/dependencies/components/story-picker";
import { useCreateDependency } from "@/features/dependencies/api/use-dependencies";
import { ESTIMATE_OPTIONS, PRIORITY_LABEL } from "@/lib/story-scales";
import { MAX_STORY_DESCRIPTION } from "@/lib/limits";
import { PrioritySelect } from "./story-fields";
import { TaskPriority } from "../types";
import { useAutofill } from "../hooks/use-autofill";
import {
  AUTOFILL_FIELDS,
  AUTOFILL_MAX_IDEA,
  AUTOFILL_MESSAGES,
  QUICK_FILL_EMPTY_MESSAGE,
  QUICK_FILL_MESSAGE,
  isEmptyValue,
  planAutofill,
  resultToFields,
  type AutofillField,
  type AutofillResult,
  type FieldValues,
} from "../lib/autofill";
import { formHasContent, missingRequired, pendingMessage, stillNeeded, submitHint, type FormSnapshot } from "../lib/create-form";

/** Point values and their meaning, from the shared scale. */
const ESTIMATES = ESTIMATE_OPTIONS.map((o) => ({ value: o.value, label: o.label.split(" · ")[1] }));

const STATUS_LABEL: Record<TaskStatus, string> = {
  [TaskStatus.BACKLOG]: "Backlog",
  [TaskStatus.TODO]: "Todo",
  [TaskStatus.IN_PROGRESS]: "In Progress",
  [TaskStatus.IN_REVIEW]: "In Review",
  [TaskStatus.DONE]: "Done",
};

/** Clicking one only puts the text in the idea box. */
const EXAMPLE_IDEAS = [
  "Fix login bug",
  "Add dark mode to the settings page by Friday",
  "Urgent: checkout crashes on iPhone, assign to me",
];

type UndoStep =
  | { kind: "fill"; before: FieldValues; aiBefore: Set<AutofillField>; count: number }
  /** Pending priority/assignee applied when a project was chosen. */
  | { kind: "pending"; before: FieldValues; aiBefore: Set<AutofillField>; count: number }
  | { kind: "suggestion"; field: AutofillField; before: unknown; wasAi: boolean; offer: unknown };

/** The form's empty value for a field (what Undo restores to). */
const emptyValue = (field: AutofillField) => (field === "name" || field === "description" ? "" : undefined);

/** A suggestion as the form stores it (dates are local Date objects). */
const toFormValue = (field: AutofillField, value: unknown) =>
  value === undefined ? emptyValue(field) : field === "dueDate" && typeof value === "string" ? dateKeyToLocalDate(value) : value;

/** Small "AI" label on a field auto-fill filled; it goes when the field is edited. */
const AiBadge = () => (
  <span className="ml-1.5 inline-flex items-center rounded bg-primary/10 px-1 py-px text-[10px] font-semibold normal-case tracking-normal text-primary">
    AI<span className="sr-only">: filled by auto-fill</span>
  </span>
);

type Pending = AutofillResult["pending"];
const hasPending = (p: Pending | null | undefined): p is Pending => !!p && (!!p.priority || !!p.assigneeId);

export const CreateTaskForm = ({ onCancel, onCreated, onContentChange, projectOptions, memberOptions, defaultProjectId, defaultStatus }: CreateTaskFormProps) => {
  const workspaceId = useWorkspaceId();
  const { mutate, isPending } = useCreateTask();
  const { mutateAsync: addDependency } = useCreateDependency();
  // Stories this new story waits on; linked right after it is created.
  const [blockers, setBlockers] = useState<Array<{ id: string; name: string }>>([]);

  const [aiPrompt, setAiPrompt] = useState("");
  const ideaRef = useRef<HTMLTextAreaElement>(null);

  const formRef = useRef<HTMLFormElement>(null);
  /** Set after a Create story click that failed validation. */
  const [triedSubmit, setTriedSubmit] = useState(false);

  const form = useForm<TaskFormInput, unknown, TaskFormValues>({
    resolver: zodResolver(taskFormSchema),
    // We focus the first missing field ourselves (selects and the date
    // picker have no ref the form library can focus).
    shouldFocusError: false,
    defaultValues: {
      // BUG-24: opening the dialog from a project page preselects it.
      projectId: defaultProjectId ?? undefined,
      status: defaultStatus,
      // QA-12: text inputs start controlled ("" rather than undefined).
      name: "",
      description: "",
    },
  });

  // ── Auto-fill ──────────────────────────────────────────────────────────
  const autofill = useAutofill();
  /** Fields auto-fill filled that the user has not edited since ("AI" label). */
  const [aiFields, setAiFields] = useState<Set<AutofillField>>(new Set());
  const aiFieldsRef = useRef(aiFields);
  aiFieldsRef.current = aiFields;
  /** Suggestions for fields the user filled differently. */
  const [offers, setOffers] = useState<FieldValues>({});
  /**
   * Undo steps, newest last: a fill (all fields it wrote) or one "Use
   * suggestion" (the text it replaced, which may be the user's own).
   */
  const [undoStack, setUndoStack] = useState<UndoStep[]>([]);
  const undo = undoStack.length ? undoStack[undoStack.length - 1] : null;
  const [source, setSource] = useState<"ai" | "quick" | null>(null);
  const [extras, setExtras] = useState<{ estimateReason: string | null; question: string | null }>({ estimateReason: null, question: null });
  const [lastIdea, setLastIdea] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  /** Who can be assigned in each project (from the last result). */
  const assignable = useRef<Record<string, string[]> | null>(null);
  const editedWhileLoading = useRef(new Set<AutofillField>());
  const loading = useRef(false);
  loading.current = autofill.isLoading;
  /** True while auto-fill or Undo writes fields (not a user edit). */
  const applying = useRef(false);
  /** Priority/assignee waiting for a project (no project was chosen yet). */
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  const setPendingBoth = (value: Pending | null) => {
    pendingRef.current = hasPending(value) ? value : null;
    setPending(pendingRef.current);
  };
  /** Projects where a priority may be set (from the last result). */
  const canPlan = useRef<string[]>([]);

  const projectName = useCallback((id: unknown) => projectOptions.find((p) => p.id === id)?.name ?? "this project", [projectOptions]);
  const memberName = useCallback((id: unknown) => memberOptions.find((m) => m.id === id)?.name ?? "The assignee", [memberOptions]);

  /** After a project change, clear an assignee who can't work there, and say so. */
  const checkAssignee = useCallback((projectId: unknown, assigneeId: unknown) => {
    const map = assignable.current;
    if (!map || !projectId || !assigneeId || !(String(projectId) in map)) return;
    if (map[String(projectId)].includes(String(assigneeId))) return;
    applying.current = true;
    form.setValue("assigneeId", "", { shouldDirty: true });
    applying.current = false;
    setAiFields((prev) => {
      if (!prev.has("assigneeId")) return prev;
      const next = new Set(prev);
      next.delete("assigneeId");
      return next;
    });
    setOffers((prev) => {
      if (prev.assigneeId === undefined) return prev;
      const next = { ...prev };
      delete next.assigneeId;
      return next;
    });
    setAiNotice(`${memberName(assigneeId)} can't be assigned stories in ${projectName(projectId)}, so the assignee was cleared.`);
  }, [form, memberName, projectName]);

  /**
   * A project was chosen: apply the waiting priority and assignee where that
   * project allows them, into fields that are still empty (or AI-filled).
   * A field I set myself keeps my choice. No AI call; the server checks
   * everything again when the story is created.
   */
  const applyPending = useCallback((projectId: unknown) => {
    const waiting = pendingRef.current;
    if (!waiting || !projectId) return;
    const pid = String(projectId);
    const values = form.getValues();
    const marked = aiFieldsRef.current;
    const free = (field: "priority" | "assigneeId") =>
      isEmptyValue(values[field]) || values[field] === TaskPriority.NONE || marked.has(field);
    const left: Pending = { ...waiting };
    const apply: FieldValues = {};
    if (waiting.priority) {
      if (!free("priority")) left.priority = null;
      else if (canPlan.current.includes(pid)) {
        apply.priority = waiting.priority;
        left.priority = null;
      }
    }
    if (waiting.assigneeId) {
      const allowed = (assignable.current?.[pid] ?? []).includes(waiting.assigneeId);
      if (!free("assigneeId") || allowed) {
        if (allowed && free("assigneeId")) apply.assigneeId = waiting.assigneeId;
        left.assigneeId = null;
        left.assigneeIsMe = false;
      }
    }
    const fields = Object.keys(apply) as AutofillField[];
    if (fields.length) {
      const before: FieldValues = {};
      for (const f of fields) before[f] = values[f as keyof typeof values];
      applying.current = true;
      for (const f of fields) form.setValue(f, apply[f] as never, { shouldDirty: true });
      applying.current = false;
      form.clearErrors(fields);
      setUndoStack((stack) => [...stack, { kind: "pending", before, aiBefore: new Set(marked), count: fields.length }]);
      setAiFields((prev) => {
        const next = new Set(prev);
        fields.forEach((f) => next.add(f));
        return next;
      });
      setAiNotice(null);
    }
    setPendingBoth(left);
    if (hasPending(left)) setAiNotice(`Not allowed in ${projectName(pid)}.`);
  }, [form, projectName]);

  // A user edit removes the field's "AI" label, and is never overwritten by
  // a result that is still loading.
  useEffect(() => {
    const sub = form.watch((values, { name, type }) => {
      if (!name || !(AUTOFILL_FIELDS as readonly string[]).includes(name)) return;
      const field = name as AutofillField;
      if (type === "change") {
        if (loading.current) editedWhileLoading.current.add(field);
        setAiFields((prev) => {
          if (!prev.has(field)) return prev;
          const next = new Set(prev);
          next.delete(field);
          return next;
        });
      }
      if (field === "projectId" && !applying.current) {
        checkAssignee(values.projectId, values.assigneeId);
        applyPending(values.projectId);
      }
    });
    return () => sub.unsubscribe();
  }, [form, checkAssignee, applyPending]);

  const currentFields = (): FieldValues => {
    const v = form.getValues();
    return {
      name: v.name, description: v.description, projectId: v.projectId, assigneeId: v.assigneeId,
      dueDate: v.dueDate, priority: v.priority, weight: v.weight, status: v.status,
    };
  };

  const handleGenerate = async () => {
    const idea = aiPrompt.trim();
    if (!idea || autofill.isLoading) return;
    setAiNotice(null);
    setLastIdea(idea);
    editedWhileLoading.current = new Set();

    // Fields still marked "AI" may be replaced, so they are not sent as filled.
    const current = currentFields();
    const marked = aiFieldsRef.current;
    const mine = (f: AutofillField) => (!marked.has(f) && !isEmptyValue(current[f]) ? current[f] : undefined);
    const due = mine("dueDate");
    const result = await autofill.run({
      workspaceId,
      idea,
      // Try again always asks for a new answer instead of a saved one.
      fresh: canRetry,
      currentProjectId: (mine("projectId") as string | undefined) ?? defaultProjectId ?? null,
      filled: {
        name: mine("name") as string | undefined,
        description: mine("description") as string | undefined,
        projectId: mine("projectId") as string | undefined,
        assigneeId: mine("assigneeId") as string | undefined,
        dueDate: due instanceof Date ? localDateToKey(due) : undefined,
        status: mine("status") as string | undefined,
        priority: mine("priority") as string | undefined,
        estimate: mine("weight") as number | undefined,
      },
    });
    if (!result) return;

    assignable.current = result.assignable;
    canPlan.current = result.canPlan ?? [];
    const plan = planAutofill({
      current: currentFields(),
      aiMarked: aiFieldsRef.current,
      editedWhileLoading: editedWhileLoading.current,
      proposal: resultToFields(result),
      canAssign: (p, m) => (result.assignable[p] ?? []).includes(m),
    });
    const applied = Object.keys(plan.apply) as AutofillField[];
    applying.current = true;
    for (const field of applied) {
      form.setValue(field, toFormValue(field, plan.apply[field]) as never, { shouldDirty: true });
    }
    applying.current = false;
    form.clearErrors(applied);

    const nextAi = new Set(aiFieldsRef.current);
    applied.forEach((f) => nextAi.add(f));
    setUndoStack(applied.length ? [{ kind: "fill", before: plan.before, aiBefore: new Set(aiFieldsRef.current), count: applied.length }] : []);
    setSource(result.source ?? "ai");
    setAiFields(nextAi);
    setOffers(plan.offers);
    setExtras({ estimateReason: result.estimateReason, question: result.question });
    // Priority and assignee wait for a project; one chosen while loading counts.
    setPendingBoth(result.pending ?? null);
    if (form.getValues("projectId")) applyPending(form.getValues("projectId"));
  };

  /**
   * Undo the last step: a fill, or a "Use suggestion" (which puts back the
   * text it replaced, and the suggestion). Fields edited since are kept.
   */
  const handleUndo = () => {
    if (!undo) return;
    const nextAi = new Set(aiFieldsRef.current);
    let keptEdits = false;
    applying.current = true;
    if (undo.kind === "suggestion") {
      if (aiFieldsRef.current.has(undo.field)) {
        form.setValue(undo.field, toFormValue(undo.field, undo.before) as never, { shouldDirty: true });
        if (undo.wasAi) nextAi.add(undo.field);
        else nextAi.delete(undo.field);
        setOffers((prev) => ({ ...prev, [undo.field]: undo.offer }));
      } else {
        keptEdits = true;
      }
    } else {
      for (const field of Object.keys(undo.before) as AutofillField[]) {
        // A field edited since the fill stays as the user left it.
        if (!aiFieldsRef.current.has(field)) {
          keptEdits = true;
          continue;
        }
        form.setValue(field, toFormValue(field, undo.before[field]) as never, { shouldDirty: true });
        if (undo.aiBefore.has(field)) nextAi.add(field);
        else nextAi.delete(field);
      }
      // Undoing the fill drops its suggestions too; undoing the pending
      // step only takes back the priority/assignee it applied.
      if (undo.kind === "fill") {
        setOffers({});
        setExtras({ estimateReason: null, question: null });
        setPendingBoth(null);
      }
    }
    applying.current = false;
    setAiFields(nextAi);
    setUndoStack((stack) => stack.slice(0, -1));
    setAiNotice(keptEdits ? "Undone. Your own edits were kept." : "Undone.");
  };

  const acceptSuggestion = (field: AutofillField) => {
    const value = offers[field];
    if (value === undefined) return;
    const before = form.getValues(field);
    // Read now: state updaters run later, after the field is marked "AI".
    const step: UndoStep = { kind: "suggestion", field, before, wasAi: aiFieldsRef.current.has(field), offer: value };
    form.setValue(field, toFormValue(field, value) as never, { shouldDirty: true, shouldValidate: true });
    setUndoStack((stack) => [...stack, step]);
    setAiNotice(null);
    setAiFields((prev) => new Set(prev).add(field));
    setOffers((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const describe = (field: AutofillField, value: unknown): string => {
    switch (field) {
      case "projectId": return projectName(value);
      case "assigneeId": return memberName(value);
      case "dueDate": return typeof value === "string" ? dateKeyToLocalDate(value).toLocaleDateString(undefined, { dateStyle: "medium" }) : "";
      case "priority": return PRIORITY_LABEL[value as TaskPriority] ?? String(value);
      case "weight": return `${value} ${value === 1 ? "point" : "points"}`;
      case "status": return STATUS_LABEL[value as TaskStatus] ?? String(value);
      case "description": {
        const text = String(value).replace(/\s+/g, " ");
        return text.length > 140 ? `${text.slice(0, 140)}…` : text;
      }
      default: return String(value);
    }
  };

  /** "Use suggestion" under a field the user filled differently. */
  const suggestion = (field: AutofillField) => {
    const value = offers[field];
    if (value === undefined) return null;
    const text = describe(field, value);
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span className="min-w-0 break-words">
          AI suggests: <span className="text-foreground">{text}</span>
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="h-6 px-2"
          onClick={() => acceptSuggestion(field)}
          aria-label={`Use suggestion for ${field === "name" ? "story name" : field === "weight" ? "estimate" : field.replace("Id", "")}: ${text}`}
        >
          Use suggestion
        </Button>
      </div>
    );
  };

  const fieldLabel = (field: AutofillField, text: string, extra = "") => (
    <FormLabel className={cn("text-xs text-muted-foreground uppercase tracking-wider font-semibold", extra)}>
      {text}
      {aiFields.has(field) && <AiBadge />}
    </FormLabel>
  );

  const isGenerating = autofill.isLoading;
  const canRetry = lastIdea !== null && lastIdea === aiPrompt.trim() && autofill.state.status !== "idle";
  const errorMessage = autofill.state.status === "error" ? AUTOFILL_MESSAGES[autofill.state.code] : null;

  // Live values, for the required-field messages and the "discard?" check.
  const watched = form.watch() as FormSnapshot;
  const missing = missingRequired(watched);
  const hint = triedSubmit ? submitHint(missing) : null;
  const hasContent = formHasContent(watched, { projectId: defaultProjectId, status: defaultStatus }, { idea: aiPrompt, blockers: blockers.length });
  useEffect(() => {
    onContentChange?.(hasContent);
  }, [hasContent, onContentChange]);
  const pendingText = pending
    ? pendingMessage({ priority: pending.priority, assignee: pending.assigneeId ? (pending.assigneeIsMe ? "you" : memberName(pending.assigneeId)) : null })
    : null;

  /** Failed validation: say what's missing and take me to the first one. */
  const onInvalid = () => {
    setTriedSubmit(true);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        if (!first) return;
        const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        first.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
        first.focus({ preventScroll: true });
      }),
    );
  };

  const onSubmit = (values: TaskFormValues) => {
    mutate({ json: { ...values, dueDate: localDateToKey(values.dueDate), workspaceId } }, {
      onSuccess: async ({ data }) => {
        // Link the chosen blockers now that the story exists. A failure is
        // reported by the hook's toast; the story itself is already saved.
        await Promise.allSettled(blockers.map((b) => addDependency({ json: { blockerId: b.id, blockedId: data.$id } })));
        setBlockers([]);
        form.reset();
        setAiFields(new Set());
        setOffers({});
        setUndoStack([]);
        setPendingBoth(null);
        setTriedSubmit(false);
        (onCreated ?? onCancel)?.();
      }
    });
  };

  const currentWeight = form.watch("weight");
  const selectedWeightObj = ESTIMATES.find(w => w.value === currentWeight);

  return (
    <Card className="w-full h-full border-none shadow-none rounded-xl bg-neutral-50/50 dark:bg-neutral-900/50">
      <CardHeader className="flex p-7 pb-6">
        <div className="flex justify-between items-start">
          <div>
            <CardTitle className="text-xl font-semibold">
              Create new story
            </CardTitle>
            <p className="text-sm text-muted-foreground mt-1.5">
              Turn an idea into a clear, actionable story.
            </p>
          </div>
          {/* BUG-24: the dialog already has a close (×) button. */}
        </div>
      </CardHeader>

      <CardContent className="p-7 pt-0 flex flex-col gap-y-8">
        {/* Auto-fill: suggestions only; nothing is saved until "Create story". */}
        <section className="bg-card p-5 rounded-xl border shadow-sm" aria-labelledby="autofill-heading">
          <div className="flex items-center gap-2 mb-1.5">
            <Sparkles className="w-4 h-4 text-primary" aria-hidden />
            <h3 id="autofill-heading" className="font-medium text-sm">Generate with AI</h3>
          </div>
          <p id="autofill-help" className="text-xs text-muted-foreground mb-4">
            Describe your idea. Auto-fill only fills empty fields, and nothing is saved until you click Create story.
          </p>

          <div className="flex flex-col gap-3">
            <Textarea
              ref={ideaRef}
              aria-label="Story idea"
              aria-describedby="autofill-help autofill-privacy autofill-shortcut"
              placeholder="e.g. Build driver registration with OTP and document checks by Friday"
              value={aiPrompt}
              maxLength={AUTOFILL_MAX_IDEA}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void handleGenerate();
                }
              }}
              readOnly={isGenerating}
              className="min-h-[100px] resize-none border-border focus-visible:ring-1"
            />
            <p id="autofill-privacy" className="-mt-1.5 text-xs text-muted-foreground">
              Your idea is sent to an AI service. Don&apos;t include private information.
            </p>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span>Try:</span>
              {EXAMPLE_IDEAS.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => {
                    setAiPrompt(idea);
                    ideaRef.current?.focus();
                  }}
                  className="max-w-full truncate rounded-full border bg-background px-2.5 py-1 text-left text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {idea}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p id="autofill-shortcut" className="text-xs text-muted-foreground">
                <span className="hidden sm:inline">Ctrl or ⌘ + Enter to auto-fill · </span>
                {aiPrompt.length} / {AUTOFILL_MAX_IDEA}
              </p>
              <div className="flex items-center gap-2">
                {isGenerating && (
                  <Button type="button" variant="ghost" size="sm" onClick={autofill.cancel} aria-label="Cancel auto-fill">
                    Cancel
                  </Button>
                )}
                <Button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={isGenerating || !aiPrompt.trim()}
                  variant="secondary"
                  size="sm"
                  aria-busy={isGenerating}
                  className="gap-1.5 border border-primary/20 bg-primary/10 text-primary hover:bg-primary/15"
                >
                  {isGenerating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" aria-hidden />
                  )}
                  {isGenerating ? "Generating…" : canRetry ? "Try again" : "Auto-fill"}
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 text-xs empty:hidden">
              <p role="status" aria-live="polite" className="text-muted-foreground empty:hidden">
                {isGenerating
                  ? "Filling in the form…"
                  : errorMessage ??
                    (autofill.state.status === "cancelled"
                      ? "Cancelled. Your text is kept."
                      : autofill.state.status !== "done"
                        ? null
                        : [
                            source === "quick" ? (undoStack.length ? QUICK_FILL_MESSAGE : QUICK_FILL_EMPTY_MESSAGE) : null,
                            undo?.kind === "suggestion"
                              ? "Suggestion used."
                              : undo
                                ? `Filled ${undo.count} ${undo.count === 1 ? "field" : "fields"}.`
                                : source !== "quick" && !extras.question && Object.keys(offers).length > 0
                                  ? "Your fields are kept. See the suggestions below."
                                  : null,
                          ]
                            .filter(Boolean)
                            .join(" ") || null)}
                {!isGenerating && aiNotice ? ` ${aiNotice}` : null}
                {!isGenerating && autofill.state.status === "done" && pendingText ? ` ${pendingText}.` : null}
                {!isGenerating && autofill.state.status === "done" && undoStack.length > 0 && stillNeeded(missing)
                  ? ` ${stillNeeded(missing)}.`
                  : null}
              </p>
              {!isGenerating && extras.question && (
                <p className="text-foreground">
                  <span className="font-medium">One question:</span> {extras.question}
                </p>
              )}
              {!isGenerating && undo && (
                <div>
                  <Button type="button" variant="outline" size="xs" onClick={handleUndo}>
                    Undo
                  </Button>
                </div>
              )}
            </div>
          </div>
        </section>

        <Form {...form}>
          <form ref={formRef} onSubmit={form.handleSubmit(onSubmit, onInvalid)} noValidate className="flex flex-col gap-y-8">
            {/* Story Information Section */}
            <section>
              <h3 className="font-medium text-sm mb-1.5">Story information</h3>
              <p className="text-xs text-muted-foreground mb-5">Define what this story is about.</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-card p-5 rounded-xl border shadow-sm">
                <div className="md:col-span-1 flex flex-col gap-y-4">
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        {fieldLabel("name", "Story Name")}
                        <FormControl>
                          <Input
                            {...field}
                            placeholder="Enter story name"
                            className="text-base h-11"
                          />
                        </FormControl>
                        <FormMessage />
                      {suggestion("name")}
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="dueDate"
                    render={({ field }) => (
                      <FormItem>
                        {fieldLabel("dueDate", "Due Date")}
                        <FormControl>
                          <DatePicker {...field} className="w-full h-10" />
                        </FormControl>
                        <FormMessage />
                      {suggestion("dueDate")}
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                      <FormItem>
                        {fieldLabel("status", "Status")}
                        <Select
                          value={field.value ?? ""}
                          onValueChange={field.onChange}
                        >
                          <FormControl>
                            <SelectTrigger className="h-10">
                              <SelectValue placeholder="Select status" />
                            </SelectTrigger>
                          </FormControl>
                          <FormMessage />
                          <SelectContent>
                            <SelectItem value={TaskStatus.BACKLOG}>Backlog</SelectItem>
                            <SelectItem value={TaskStatus.TODO}>Todo</SelectItem>
                            <SelectItem value={TaskStatus.IN_PROGRESS}>In Progress</SelectItem>
                            <SelectItem value={TaskStatus.IN_REVIEW}>In Review</SelectItem>
                            <SelectItem value={TaskStatus.DONE}>Done</SelectItem>
                          </SelectContent>
                        </Select>
                      {suggestion("status")}
                      </FormItem>
                    )}
                  />
                </div>

                <div className="md:col-span-1 flex flex-col gap-y-4">
                  <FormField
                    control={form.control}
                    name="projectId"
                    render={({ field }) => (
                      <FormItem>
                        {fieldLabel("projectId", "Project")}
                        <Select
                          value={field.value ?? ""}
                          onValueChange={field.onChange}
                        >
                          <FormControl>
                            <SelectTrigger className="h-10">
                              <SelectValue placeholder="Select project" />
                            </SelectTrigger>
                          </FormControl>
                          <FormMessage />
                          <SelectContent>
                            {projectOptions.map((project) => (
                              <SelectItem key={project.id} value={project.id}>
                                <div className="flex items-center gap-x-2">
                                  <ProjectAvatar
                                    className="size-6"
                                    name={project.name}
                                    image={project.imageUrl}
                                  />
                                  {project.name}
                                </div>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      {suggestion("projectId")}
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="assigneeId"
                    render={({ field }) => (
                      <FormItem>
                        {fieldLabel("assigneeId", "Assignee")}
                        <Select
                          value={field.value ?? ""}
                          onValueChange={field.onChange}
                        >
                          <FormControl>
                            <SelectTrigger className="h-10">
                              <SelectValue placeholder="Select assignee" />
                            </SelectTrigger>
                          </FormControl>
                          <FormMessage />
                          <SelectContent>
                            {memberOptions.map((member) => (
                              <SelectItem key={member.id} value={member.id}>
                                <div className="flex items-center gap-x-2">
                                  <MemberAvatar
                                    className="size-6"
                                    name={member.name}
                                  />
                                  <div className="flex items-center gap-x-1.5">
                                    <span>{member.name}</span>
                                    {member.designation && (
                                      <span className="text-xs text-muted-foreground font-normal">
                                        ({member.designation})
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      {suggestion("assigneeId")}
                      </FormItem>
                    )}
                  />
                </div>
                <div className="md:col-span-2">
                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        {fieldLabel("description", "Description")}
                        <FormControl>
                          <Textarea
                            {...field}
                            value={field.value ?? ""}
                            maxLength={MAX_STORY_DESCRIPTION}
                            rows={6}
                            placeholder="What and why. Acceptance criteria can go at the end."
                            className="min-h-[140px] resize-y"
                          />
                        </FormControl>
                        <p className="text-right text-xs text-muted-foreground">
                          {(field.value ?? "").length} / {MAX_STORY_DESCRIPTION}
                        </p>
                        <FormMessage />
                        {suggestion("description")}
                      </FormItem>
                    )}
                  />
                </div>
              </div>
            </section>

            {/* Planning Section */}
            <section>
              <h3 className="font-medium text-sm mb-1.5">Planning</h3>
              <p className="text-xs text-muted-foreground mb-5">How important it is, and how much effort it takes.</p>

              <div className="bg-card p-5 rounded-xl border shadow-sm space-y-5">
                <FormField
                  control={form.control}
                  name="priority"
                  render={({ field }) => (
                    <FormItem>
                      {fieldLabel("priority", "Priority", "mb-3 block")}
                      <FormControl>
                        <PrioritySelect value={field.value} onChange={field.onChange} />
                      </FormControl>
                      <FormMessage />
                    {suggestion("priority")}
                      </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="weight"
                  render={({ field }) => (
                    <FormItem>
                      {fieldLabel("weight", "Estimate (points)", "mb-3 block")}
                      <FormControl>
                        <div className="flex flex-col gap-3" role="group" aria-label="Estimate in points">
                          <div className="flex flex-wrap gap-2">
                            {ESTIMATES.map(({ value }) => {
                              const isSelected = field.value === value;
                              return (
                                <button
                                  key={value}
                                  type="button"
                                  aria-pressed={isSelected}
                                  aria-label={`${value} points`}
                                  onClick={() => field.onChange(isSelected ? undefined : value)}
                                  className={cn(
                                    "flex items-center justify-center w-12 h-10 rounded-lg text-sm font-medium transition-colors border",
                                    isSelected
                                      ? "bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900 dark:border-white"
                                      : "bg-background text-muted-foreground border-border hover:bg-neutral-100 hover:text-neutral-900 dark:bg-neutral-950 dark:text-neutral-400 dark:border-neutral-800 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
                                  )}
                                >
                                  {value}
                                </button>
                              );
                            })}
                          </div>

                          <div className="min-h-5">
                            {selectedWeightObj && (
                              <p className="text-sm text-muted-foreground">
                                <span className="font-medium text-foreground">{selectedWeightObj.value}</span>
                                <span className="mx-2">·</span>
                                {selectedWeightObj.label}
                              </p>
                            )}
                            {aiFields.has("weight") && extras.estimateReason && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                <span className="font-medium text-primary">AI:</span> {extras.estimateReason}
                              </p>
                            )}
                          </div>
                        </div>
                      </FormControl>
                      <FormMessage />
                    {suggestion("weight")}
                      </FormItem>
                  )}
                />
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider font-semibold mb-2">Blocked by</p>
                  <p className="mb-2 text-xs text-muted-foreground">Stories that must be finished first (optional).</p>
                  {blockers.length > 0 && (
                    <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Blocked by">
                      {blockers.map((b) => (
                        <li key={b.id} className="inline-flex items-center gap-1 rounded-md border bg-muted px-2 py-1 text-xs">
                          {b.name}
                          <button
                            type="button"
                            className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => setBlockers((list) => list.filter((x) => x.id !== b.id))}
                            aria-label={`Remove blocker ${b.name}`}
                          >
                            <X className="size-3" aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <StoryPicker
                    workspaceId={workspaceId}
                    exclude={blockers.map((b) => b.id)}
                    label="Add blocker"
                    onPick={(story) => setBlockers((list) => (list.some((x) => x.id === story.id) ? list : [...list, story]))}
                  />
                </div>
              </div>
            </section>

            <div className="pt-2">
              <DottedSeparator className="mb-6" />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p role="alert" className="min-w-0 flex-1 text-sm font-medium text-destructive empty:hidden">
                  {hint}
                </p>
                <div className="ml-auto flex items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onCancel}
                    disabled={isPending}
                    className={cn("bg-card", !onCancel && "hidden")}
                  >
                    Cancel
                  </Button>
                  <Button
                    disabled={isPending}
                    type="submit"
                  >
                    Create story
                  </Button>
                </div>
              </div>
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
};
