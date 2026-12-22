/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */

"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useState, useRef, useEffect, useMemo } from "react";
import { setAIAssistantOpen, useAIAssistantOpen } from "../hooks/use-ai-assistant-open";
import { X, Send, Sparkles, Bot, CornerDownLeft, Loader2, Square, RotateCcw } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { useCurrentMember } from "@/features/members/api/use-current-member";
import { WorkspacePermission } from "@/lib/rbac";
import { useProjectId } from "@/features/projects/hooks/use-project-id";
import { useTaskId } from "@/features/tasks/hooks/use-task-id";
import { useGetWorkspace } from "@/features/workspaces/api/use-get-workspace";
import { useGetProject } from "@/features/projects/api/use-get-project";
import { useGetTask } from "@/features/tasks/api/use-get-task";

import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";

import { cn } from "@/lib/utils";
import { browserTimeZone } from "@/lib/dates";
import { TaskUpdatePreview, type TaskUpdateProposal } from "./task-update-preview";
import { TaskGenerationPreview, type TaskProposal } from "./task-generation-preview";
import { StoryPlanPreview, type StoryPlanProposal } from "./story-plan-preview";

const WorkspaceBadge = ({ id }: { id: string }) => {
  const { data } = useGetWorkspace({ workspaceId: id });
  if (!data) return null;
  return <Badge variant="outline" className="text-xs bg-muted/50 font-normal shadow-sm">Workspace: {data.name}</Badge>;
};

const ProjectBadge = ({ id }: { id: string }) => {
  const { data } = useGetProject({ projectId: id });
  if (!data) return null;
  return <Badge variant="outline" className="text-xs bg-muted/50 font-normal shadow-sm">Project: {data.name}</Badge>;
};

const TaskBadge = ({ id }: { id: string }) => {
  const { data } = useGetTask({ taskId: id });
  if (!data) return null;
  return <Badge variant="outline" className="text-xs bg-muted/50 font-normal shadow-sm">Task: {data.name}</Badge>;
};

const AIMessageContent = ({ content }: { content: string }) => {
  return (
    <div className="text-sm break-words"><ReactMarkdown remarkPlugins={[remarkGfm]}
      components={{
        p: ({ node, ...props }: any) => <p className="mb-2 last:mb-0 leading-relaxed" {...props} />,
        a: ({ node, ...props }: any) => <a className="text-blue-600 hover:underline font-medium" {...props} />,
        h1: ({ node, ...props }: any) => <h1 className="text-lg font-semibold mt-4 mb-2" {...props} />,
        h2: ({ node, ...props }: any) => <h2 className="text-base font-semibold mt-4 mb-2" {...props} />,
        h3: ({ node, ...props }: any) => <h3 className="text-sm font-semibold mt-3 mb-2" {...props} />,
        ul: ({ node, ...props }: any) => <ul className="list-disc pl-5 mb-3 space-y-1" {...props} />,
        ol: ({ node, ...props }: any) => <ol className="list-decimal pl-5 mb-3 space-y-1" {...props} />,
        li: ({ node, ...props }: any) => <li className="leading-relaxed" {...props} />,
        strong: ({ node, ...props }: any) => <strong className="font-semibold" {...props} />,
        code: ({ node, className, children, ...props }: any) => {
          const match = /language-(\w+)/.exec(className || "");
          const isInline = !match && !className?.includes("language-");
          if (isInline) {
            return (
              <code className="bg-muted px-1.5 py-0.5 rounded-md text-xs font-mono" {...props}>
                {children}
              </code>
            );
          }
          return (
            <div className="overflow-x-auto bg-[#1e1e2e] text-[#cdd6f4] p-3 rounded-md my-3 text-xs font-mono border border-gray-800">
              <code className={className} {...props}>
                {children}
              </code>
            </div>
          );
        },
        pre: ({ node, ...props }: any) => <pre className="m-0" {...props} />,
        table: ({ node, ...props }: any) => (
          <div className="overflow-x-auto my-3 rounded-md border">
            <table className="min-w-full border-collapse text-sm" {...props} />
          </div>
        ),
        th: ({ node, ...props }: any) => <th className="border-b px-3 py-2 bg-muted font-medium text-left" {...props} />,
        td: ({ node, ...props }: any) => <td className="border-b px-3 py-2" {...props} />,
        blockquote: ({ node, ...props }: any) => <blockquote className="border-l-2 border-primary pl-4 italic text-muted-foreground my-2" {...props} />,
      }}
    >
      {content}
    </ReactMarkdown></div>
  );
};

const SUGGESTIONS = [
  "What projects are in this workspace?",
  "What stories are assigned to me?",
  "How healthy is this project?",
  "What should we work on today?",
  "Show overdue stories.",
  "Summarize this project.",
  "Build a login system and distribute the work.",
];

/** Friendly labels for the "working" indicator of each tool (BUG-14). */
const TOOL_LABELS: Record<string, string> = {
  getMyTasks: "Looking up your stories",
  getTasks: "Looking up stories",
  getProjects: "Looking up projects",
  getMembers: "Looking up members",
  getMembersWithWorkload: "Checking team workload",
  getProjectHealth: "Analysing project health",
  getBottlenecks: "Looking for bottlenecks",
  getHandoverBrief: "Preparing a handover brief",
  explainChangeImpact: "Working out the impact",
  getDependencies: "Checking dependencies",
};

/** After this long without a finished reply, offer to stop (BUG-14). */
const SLOW_RESPONSE_MS = 20_000;

type AnyPart = { type: string; state?: string; text?: string; toolCallId?: string; input?: unknown; errorText?: string };

const isProposalPart = (part: AnyPart) =>
  part.type === "tool-proposeStory" || part.type === "tool-proposeStoryPlan" || part.type === "tool-proposeTaskUpdate";

const isPending = (part: AnyPart) =>
  part.state === "input-streaming" || part.state === "input-available";

/** The assistant is available to roles with workspace.ai.use (not viewers). */
/**
 * The launcher, in the page header next to search. It used to float in the
 * bottom-right corner, where it covered row menus, badges and buttons.
 */
export const AIAssistantButton = () => {
  const workspaceId = useWorkspaceId();
  const { can, isLoading } = useCurrentMember({ workspaceId });
  const isOpen = useAIAssistantOpen();
  if (!workspaceId || isLoading || !can(WorkspacePermission.USE_AI)) return null;
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setAIAssistantOpen(!isOpen)}
      aria-label="Open AI assistant"
      aria-expanded={isOpen}
      data-ai-launcher
    >
      <Sparkles className="h-5 w-5" aria-hidden />
    </Button>
  );
};

export const AIAssistant = () => {
  const workspaceId = useWorkspaceId();
  const { can, isLoading } = useCurrentMember({ workspaceId });
  if (isLoading || !can(WorkspacePermission.USE_AI)) return null;
  return <AIAssistantPanel />;
};

const AIAssistantPanel = () => {
  const workspaceId = useWorkspaceId();
  const projectId = useProjectId();
  const taskId = useTaskId();

  const isOpen = useAIAssistantOpen();
  const setIsOpen = setAIAssistantOpen;
  const [input, setInput] = useState("");
  const [isSlow, setIsSlow] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);

  // The transport reads the *current* page context on every request.
  const contextRef = useRef({ workspaceId, projectId, taskId });
  contextRef.current = { workspaceId, projectId, taskId };

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/ai/chat",
        headers: () => ({ "x-timezone": browserTimeZone() }),
        body: () => ({ ...contextRef.current, timeZone: browserTimeZone() }),
      }),
    [],
  );

  // One conversation per workspace: switching workspaces never carries the
  // previous workspace's messages into the new one.
  const { messages, sendMessage, status, error, stop, regenerate, clearError } = useChat({ id: `assistant-${workspaceId}`, transport });

  const isLoading = status === "submitted" || status === "streaming";

  // Auto-scroll to bottom
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  // "Still working…" notice for slow replies.
  useEffect(() => {
    if (!isLoading) {
      setIsSlow(false);
      return;
    }
    const timer = setTimeout(() => setIsSlow(true), SLOW_RESPONSE_MS);
    return () => clearTimeout(timer);
  }, [isLoading, messages.length]);

  const send = (text: string) => {
    if (!text.trim() || isLoading) return;
    if (error) clearError();
    sendMessage({ text: text.trim() });
  };

  const handleSubmit = (event?: React.FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    send(input);
    setInput("");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  // Show the typing dots only while nothing else signals progress, so there
  // is never an empty bubble next to a second indicator (BUG-14).
  const lastMessage = messages[messages.length - 1];
  const lastParts = (lastMessage?.role === "assistant" ? lastMessage.parts : []) as AnyPart[];
  const hasVisibleProgress = lastParts.some(
    (p) => (p.type === "text" && p.text?.trim()) || (p.type.startsWith("tool-") && isPending(p)),
  );
  const showTyping = isLoading && !hasVisibleProgress;

  if (!workspaceId) {
    return null;
  }

  const errorView = (() => {
    if (!error) return null;
    const message = error.message ?? "";
    const is429 = message.includes("429") || message.toLowerCase().includes("quota") || message.includes("RESOURCE_EXHAUSTED") || message.toLowerCase().includes("rate limit");
    const is503 = message.includes("503") || message.toLowerCase().includes("overloaded") || message.toLowerCase().includes("service unavailable");
    const isTimeout = message.includes("AI_TIMEOUT");

    let retryDelayMessage = "Please try again after the quota resets.";
    const retryMatch = message.match(/RETRY_(\d+)/);
    if (retryMatch) {
      const seconds = parseInt(retryMatch[1], 10);
      if (seconds > 3600) {
        const hours = Math.ceil(seconds / 3600);
        retryDelayMessage = `Please try again in about ${hours} hour${hours === 1 ? "" : "s"}.`;
      } else {
        const minutes = Math.ceil(seconds / 60);
        retryDelayMessage = `Please try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
      }
    }

    return (
      <div role="alert" className="flex flex-col items-center justify-center p-4 bg-destructive/10 text-destructive rounded-lg border border-destructive/20 text-sm mt-2 text-center">
        <p className="font-medium mb-1">
          {is429 ? "The AI assistant has temporarily reached its request limit." :
            is503 ? "The AI service is temporarily busy." :
              isTimeout ? "The assistant took too long to respond." :
                "Something went wrong."}
        </p>
        <p className="text-xs opacity-80 mb-3">
          {is429 ? retryDelayMessage :
            is503 || isTimeout ? "Please try again in a moment." :
              "Failed to generate a response."}
        </p>
        {!is429 && (
          <Button variant="outline" size="sm" onClick={() => regenerate()}>
            <RotateCcw className="h-3 w-3 mr-1.5" /> Try again
          </Button>
        )}
      </div>
    );
  })();

  return (
    <>
      {isOpen && (
        <Card
          role="dialog"
          aria-label="AI assistant"
          className="fixed bottom-6 right-6 w-[400px] h-[650px] max-h-[calc(100vh-8rem)] max-w-[calc(100vw-3rem)] shadow-2xl flex flex-col z-50 overflow-hidden border-gray-200 dark:border-gray-800 bg-background sm:right-6 right-1/2 sm:translate-x-0 translate-x-1/2"
        >
          <CardHeader className="flex flex-row items-center justify-between p-4 border-b bg-muted/30 pb-4 shrink-0">
            <div className="flex flex-col gap-1.5 min-w-0">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <div className="bg-blue-100 dark:bg-blue-900/50 p-1.5 rounded-md">
                  <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                </div>
                Jira Assistant
              </CardTitle>
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground flex items-center gap-1.5 shrink-0">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                  </span>
                  AI Assistant
                </span>
                <div className="min-w-0 truncate">
                  {taskId ? <TaskBadge id={taskId} /> : projectId ? <ProjectBadge id={projectId} /> : workspaceId ? <WorkspaceBadge id={workspaceId} /> : null}
                </div>
              </div>
            </div>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsOpen(false)}
              className="text-muted-foreground hover:text-foreground h-8 w-8 -mr-2 shrink-0"
            >
              <X className="h-4 w-4" />
              <span className="sr-only">Close Assistant</span>
            </Button>
          </CardHeader>

          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto overflow-x-hidden p-4 scroll-smooth"
            aria-live="polite"
          >
            <div className="flex flex-col gap-5 pb-2">
              {messages.length === 0 && (
                <div className="flex flex-col items-center justify-center text-center mt-10 space-y-6">
                  <div className="bg-blue-100 dark:bg-blue-900/30 p-4 rounded-full">
                    <Sparkles className="h-8 w-8 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-semibold text-lg">Your intelligent assistant</h3>
                    <p className="text-sm text-muted-foreground max-w-[250px]">
                      Your workspace, projects and tasks — in one conversation.
                    </p>
                  </div>

                  <div className="flex flex-col gap-2 w-full mt-4">
                    {SUGGESTIONS.map((suggestion) => (
                      <button
                        key={suggestion}
                        onClick={() => send(suggestion)}
                        className="text-sm border rounded-lg p-3 text-left hover:bg-muted transition-colors text-muted-foreground hover:text-foreground flex items-center justify-between group"
                      >
                        {suggestion}
                        <CornerDownLeft className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((message) => {
                const parts = message.parts as AnyPart[];
                const textParts = parts.filter((p) => p.type === "text" && p.text?.trim());
                const proposalParts = parts.filter((p) => isProposalPart(p) && (p.state === "input-available" || p.state === "output-available"));
                const workingParts = parts.filter((p) => p.type.startsWith("tool-") && !isProposalPart(p) && isPending(p));
                const failedParts = parts.filter((p) => p.type.startsWith("tool-") && p.state === "output-error");

                return (
                  <div
                    key={message.id}
                    className={cn(
                      "flex flex-col gap-2 text-sm min-w-0",
                      message.role === "user" ? "items-end" : "items-start"
                    )}
                  >
                    {textParts.length > 0 && (
                      <div
                        className={cn(
                          "flex items-start gap-3 max-w-[85%] min-w-0",
                          message.role === "user" ? "flex-row-reverse" : "flex-row"
                        )}
                      >
                        {message.role === "assistant" && (
                          <div className="bg-blue-100 dark:bg-blue-900/50 p-1.5 rounded-md mt-0.5 shrink-0">
                            <Bot className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                          </div>
                        )}
                        <div
                          className={cn(
                            "rounded-xl px-4 py-3 min-w-0",
                            message.role === "user"
                              ? "bg-blue-600 text-white rounded-tr-sm"
                              : "bg-muted rounded-tl-sm border shadow-sm"
                          )}
                        >
                          {textParts.map((part, index) =>
                            message.role === "user" ? (
                              <div key={index} className="whitespace-pre-wrap break-words">{part.text}</div>
                            ) : (
                              <AIMessageContent key={index} content={part.text ?? ""} />
                            )
                          )}
                        </div>
                      </div>
                    )}

                    {workingParts.map((part) => (
                      <div key={part.toolCallId} className="flex items-center gap-2 text-xs text-muted-foreground bg-background/50 p-2 rounded border">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        {TOOL_LABELS[part.type.replace(/^tool-/, "")] ?? "Working"}…
                      </div>
                    ))}

                    {failedParts.map((part) => (
                      <div key={part.toolCallId} className="text-xs text-destructive bg-destructive/10 p-2 rounded border border-destructive/20">
                        A lookup failed. The answer may be incomplete.
                      </div>
                    ))}

                    {/* BUG-31: proposal cards use the full panel width. */}
                    {proposalParts.map((part) => (
                      <div key={part.toolCallId} className="w-full min-w-0">
                        {part.type === "tool-proposeTaskUpdate" ? (
                          <TaskUpdatePreview
                            proposal={part.input as TaskUpdateProposal}
                            proposalId={part.toolCallId ?? `${message.id}-update`}
                          />
                        ) : part.type === "tool-proposeStory" ? (
                          <TaskGenerationPreview
                            proposal={part.input as TaskProposal}
                            proposalId={part.toolCallId ?? `${message.id}-story`}
                          />
                        ) : (
                          <StoryPlanPreview
                            proposal={part.input as StoryPlanProposal}
                            proposalId={part.toolCallId ?? `${message.id}-plan`}
                            onRegenerate={() => {
                              send("Please regenerate the story plan with different assignments or subtask breakdown.");
                            }}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}

              {showTyping && (
                <div className="flex items-start gap-3" aria-label="Assistant is typing">
                  <div className="bg-blue-100 dark:bg-blue-900/50 p-1.5 rounded-md shrink-0">
                    <Bot className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div className="bg-muted rounded-xl rounded-tl-sm px-4 py-3 border shadow-sm flex items-center gap-1.5">
                    <span className="flex gap-1">
                      <span className="w-1.5 h-1.5 bg-muted-foreground/50 rounded-full animate-bounce [animation-delay:-0.3s]"></span>
                      <span className="w-1.5 h-1.5 bg-muted-foreground/50 rounded-full animate-bounce [animation-delay:-0.15s]"></span>
                      <span className="w-1.5 h-1.5 bg-muted-foreground/50 rounded-full animate-bounce"></span>
                    </span>
                  </div>
                </div>
              )}

              {isLoading && isSlow && (
                <div className="text-xs text-muted-foreground text-center">
                  This is taking longer than usual…{" "}
                  <button type="button" onClick={stop} className="underline font-medium">
                    Stop
                  </button>
                </div>
              )}

              {errorView}
            </div>
          </div>

          <div className="p-4 border-t bg-background shrink-0">
            <form
              onSubmit={handleSubmit}
              className="flex gap-2 items-end relative bg-muted/50 focus-within:bg-background border rounded-lg p-1 transition-colors"
            >
              <Textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about your workspace…"
                aria-label="Message the assistant"
                className="min-h-[44px] max-h-[120px] resize-none border-0 focus-visible:ring-0 bg-transparent py-3 px-3 shadow-none text-sm"
                disabled={isLoading}
                rows={1}
              />

              {isLoading ? (
                <Button
                  type="button"
                  size="icon"
                  variant="secondary"
                  onClick={stop}
                  className="shrink-0 h-9 w-9 mb-1 mr-1 rounded-md"
                >
                  <Square className="h-4 w-4" />
                  <span className="sr-only">Stop generating</span>
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="icon"
                  disabled={!input.trim()}
                  className="shrink-0 h-9 w-9 mb-1 mr-1 rounded-md"
                >
                  <Send className="h-4 w-4" />
                  <span className="sr-only">Send message</span>
                </Button>
              )}
            </form>
            <div className="text-[10px] text-center text-muted-foreground mt-2">
              AI can make mistakes. Verify important information.
            </div>
          </div>
        </Card>
      )}
    </>
  );
};
