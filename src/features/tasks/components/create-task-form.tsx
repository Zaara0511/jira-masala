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
import { browserTimeZone, dateKeyToLocalDate, localDateToKey, toDateKey } from "@/lib/dates";
import { useCreateTask } from "../api/use-create-task";

interface CreateTaskFormProps {
  onCancel?: () => void;
  projectOptions: { id: string, name: string, imageUrl: string }[];
  memberOptions: { id: string, name: string, designation?: string }[];
  defaultProjectId?: string | null;
  /** Preselected status, e.g. from a Kanban column's "+" (QA-8). */
  defaultStatus?: TaskStatus;
};

import { Sparkles } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { X } from "lucide-react";
import { StoryPicker } from "@/features/dependencies/components/story-picker";
import { useCreateDependency } from "@/features/dependencies/api/use-dependencies";
import { ESTIMATE_OPTIONS } from "@/lib/story-scales";
import { PrioritySelect } from "./story-fields";
import { TaskPriority } from "../types";

/** Point values and their meaning, from the shared scale. */
const ESTIMATES = ESTIMATE_OPTIONS.map((o) => ({ value: o.value, label: o.label.split(" · ")[1] }));

export const CreateTaskForm = ({ onCancel, projectOptions, memberOptions, defaultProjectId, defaultStatus }: CreateTaskFormProps) => {
  const workspaceId = useWorkspaceId();
  const { mutate, isPending } = useCreateTask();
  const { mutateAsync: addDependency } = useCreateDependency();
  // Stories this new story waits on; linked right after it is created.
  const [blockers, setBlockers] = useState<Array<{ id: string; name: string }>>([]);

  const [aiPrompt, setAiPrompt] = useState("");

  const form = useForm<TaskFormInput, unknown, TaskFormValues>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: {
      // BUG-24: opening the dialog from a project page preselects it.
      projectId: defaultProjectId ?? undefined,
      status: defaultStatus,
      // QA-12: text inputs start controlled ("" rather than undefined).
      name: "",
    },
  });

  // QA-13: a short, friendly note when auto-fill gives no usable story or fails.
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const awaitingProposal = useRef(false);

  const {
    messages: aiMessages,
    sendMessage,
    status: aiStatus,
  } = useChat({
    transport: new DefaultChatTransport({
      api: "/api/ai/chat",
      headers: () => ({ "x-timezone": browserTimeZone() }),
      body: () => ({ workspaceId, timeZone: browserTimeZone() }),
    }),
  });

  const isGenerating = aiStatus === "submitted" || aiStatus === "streaming";

  useEffect(() => {
    const lastMessage = aiMessages[aiMessages.length - 1];

    if (lastMessage?.role === "assistant") {
      for (const part of lastMessage.parts) {
        if (
          part.type === "tool-proposeStory" &&
          part.state === "input-available"
        ) {
          const proposal = part.input as {
            title?: string;
            projectId?: string;
            estimate?: number;
            priority?: TaskPriority;
            dueDate?: string;
            status?: TaskStatus;
            assigneeId?: string;
          };

          // Story Name
          if (proposal.title) {
            form.setValue("name", proposal.title);
          }

          // Project
          if (
            proposal.projectId &&
            projectOptions.some((opt) => opt.id === proposal.projectId)
          ) {
            form.setValue("projectId", proposal.projectId);
          }

          // Estimate (points) and priority are separate fields.
          if (proposal.estimate !== undefined) {
            form.setValue("weight", proposal.estimate);
          }
          if (proposal.priority) {
            form.setValue("priority", proposal.priority);
          }

          // Due Date
          // "2026-12-25" must stay Dec 25 in every timezone (BUG-15).
          const proposedKey = toDateKey(proposal.dueDate);
          if (proposedKey) {
            form.setValue("dueDate", dateKeyToLocalDate(proposedKey));
          }

          // Status
          if (proposal.status) {
            form.setValue("status", proposal.status);
          }

          // Assignee
          if (
            proposal.assigneeId &&
            memberOptions.some((member) => member.id === proposal.assigneeId)
          ) {
            form.setValue("assigneeId", proposal.assigneeId);
          }
        }
      }
    }
  }, [aiMessages, form, projectOptions, memberOptions]);

  // QA-13: when a request ends, say so if nothing usable came back. What the
  // user typed (the idea and any form fields) is never cleared.
  useEffect(() => {
    if (!awaitingProposal.current) return;
    if (aiStatus === "error") {
      awaitingProposal.current = false;
      setAiNotice("Auto-fill isn't available right now. Your text is kept, so you can try again or fill in the form yourself.");
      return;
    }
    if (aiStatus !== "ready") return;
    awaitingProposal.current = false;
    const last = aiMessages[aiMessages.length - 1];
    const usable =
      last?.role === "assistant" &&
      last.parts.some(
        (part) =>
          part.type === "tool-proposeStory" &&
          (part.state === "input-available" || part.state === "output-available") &&
          !!(part.input as { title?: string } | undefined)?.title?.trim(),
      );
    if (!usable) {
      setAiNotice("Couldn't turn that into a story. Try describing it in one sentence, or fill in the form yourself.");
    }
  }, [aiStatus, aiMessages]);

  const handleGenerate = (e: React.MouseEvent) => {
    e.preventDefault();

    if (!aiPrompt.trim()) return;
    setAiNotice(null);
    awaitingProposal.current = true;

    sendMessage({
      text: `Use the proposeStory tool for this request. Do not use proposeStoryPlan.

Generate a complete story proposal from this idea:

${aiPrompt}

This is for the Create Story form.

Return:
- a clear story title
- the most appropriate project
- a suitable assignee
- a realistic future due date
- an appropriate initial status
- an estimate in points (1, 2, 3, 5, 8 or 13)
- a priority (URGENT, HIGH, MEDIUM, LOW or NONE) only if the request implies one

Use real project and member data from the available tools.
Do not create anything in the database.
Only propose the story so the form can be auto-filled.`,
    });
  };

  const onSubmit = (values: TaskFormValues) => {
    mutate({ json: { ...values, dueDate: localDateToKey(values.dueDate), workspaceId } }, {
      onSuccess: async ({ data }) => {
        // Link the chosen blockers now that the story exists. A failure is
        // reported by the hook's toast; the story itself is already saved.
        await Promise.allSettled(blockers.map((b) => addDependency({ json: { blockerId: b.id, blockedId: data.$id } })));
        setBlockers([]);
        form.reset();
        onCancel?.();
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
        {/* AI Assistant Section */}
        <section className="bg-card p-5 rounded-xl border shadow-sm">
          <div className="flex items-center gap-2 mb-1.5">
            <Sparkles className="w-4 h-4 text-indigo-500" />
            <span className="font-medium text-sm">Generate with AI</span>
          </div>
          <p className="text-xs text-muted-foreground mb-4">Describe what you want to build.</p>

          <div className="flex flex-col gap-3">
            <Textarea
              placeholder="e.g. Build driver registration with OTP and document verification"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              disabled={isGenerating}
              className="min-h-[100px] resize-none border-neutral-200 dark:border-neutral-800 focus-visible:ring-1"
            />
            <div className="flex justify-end">
              <Button
                onClick={handleGenerate}
                disabled={isGenerating || !aiPrompt}
                variant="secondary"
                size="sm"
                className="gap-1.5 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 hover:text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50 border border-indigo-100 dark:border-indigo-900/50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {isGenerating ? "Generating..." : "Auto-fill"}
              </Button>
            </div>
            <p role="status" aria-live="polite" className="text-xs text-muted-foreground empty:hidden">
              {aiNotice}
            </p>
          </div>
        </section>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-y-8">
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
                        <FormLabel className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">
                          Story Name
                        </FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            placeholder="Enter story name"
                            className="text-base h-11"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="dueDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">
                          Due Date
                        </FormLabel>
                        <FormControl>
                          <DatePicker {...field} className="w-full h-10" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">
                          Status
                        </FormLabel>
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
                        <FormLabel className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">
                          Project
                        </FormLabel>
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
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="assigneeId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">
                          Assignee
                        </FormLabel>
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
                      <FormLabel className="text-xs text-muted-foreground uppercase tracking-wider font-semibold mb-3 block">
                        Priority
                      </FormLabel>
                      <FormControl>
                        <PrioritySelect value={field.value} onChange={field.onChange} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="weight"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs text-muted-foreground uppercase tracking-wider font-semibold mb-3 block">
                        Estimate (points)
                      </FormLabel>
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

                          <div className="h-5">
                            {selectedWeightObj && (
                              <p className="text-sm text-muted-foreground">
                                <span className="font-medium text-foreground">{selectedWeightObj.value}</span>
                                <span className="mx-2">·</span>
                                {selectedWeightObj.label}
                              </p>
                            )}
                          </div>
                        </div>
                      </FormControl>
                      <FormMessage />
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
              <div className="flex items-center justify-between">
                <div className="text-xs text-muted-foreground">
                  {/* Optional small validation/help text could go here */}
                </div>
                <div className="flex items-center gap-3">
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
