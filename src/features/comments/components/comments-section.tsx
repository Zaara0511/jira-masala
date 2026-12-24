"use client";

import { useState, useRef, useId, useLayoutEffect } from "react";
import { formatDistanceToNow } from "date-fns";
import { Send, Edit2, Trash2 } from "lucide-react";

import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { useTaskId } from "@/features/tasks/hooks/use-task-id";
import { useGetComments } from "../api/use-get-comments";
import { isPendingComment, useCreateComment } from "../api/use-create-comment";
import { useUpdateComment } from "../api/use-update-comment";
import { useDeleteComment } from "../api/use-delete-comment";
import { useGetMembers } from "@/features/members/api/use-get-members";
import { useCurrent } from "@/features/auth/api/use-current";
import { useConfirm } from "@/hooks/use-confirm";
import { Comment } from "../types";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DottedSeparator } from "@/components/dotted-separator";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface CommentsSectionProps {
  projectId?: string;
  /** Project viewers read comments but cannot write them. */
  readOnly?: boolean;
}

export const CommentsSection = ({ readOnly = false }: CommentsSectionProps) => {
  const workspaceId = useWorkspaceId();
  const taskId = useTaskId();

  const { data: comments, isLoading } = useGetComments({ taskId });
  const { data: members } = useGetMembers({ workspaceId });
  const { data: currentUser } = useCurrent();
  const [ConfirmDeleteDialog, confirmDelete] = useConfirm(
    "Delete comment",
    "This comment will be permanently deleted.",
    "destructive",
  );

  const { mutate: createComment, isPending: isCreating } = useCreateComment();
  const { mutate: updateComment, isPending: isUpdating } = useUpdateComment();
  const { mutate: deleteComment, isPending: isDeleting } = useDeleteComment();

  const [content, setContent] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");

  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(-1);
  // QA-11: the highlighted person in the mention list (keyboard and pointer).
  const [activeMention, setActiveMention] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mentionListId = useId();
  // Where to put the caret after a mention is inserted; applied right after
  // React writes the new text, so the next keystroke lands in the right place.
  const pendingCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingCaret.current === null) return;
    textareaRef.current?.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [content]);

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setContent(val);

    const cursor = e.target.selectionStart;
    const textBeforeCursor = val.slice(0, cursor);
    const lastAtPos = textBeforeCursor.lastIndexOf("@");

    if (lastAtPos !== -1) {
      const textAfterAt = textBeforeCursor.slice(lastAtPos + 1);
      if (!/\s/.test(textAfterAt)) {
        setMentionQuery(textAfterAt);
        setMentionIndex(lastAtPos);
        setActiveMention(0);
        return;
      }
    }
    setMentionQuery(null);
  };

  const filteredMembers = mentionQuery !== null && members?.documents
    ? members.documents.filter(m => m.name.toLowerCase().includes(mentionQuery.toLowerCase()))
    : [];

  const mentionOpen = mentionQuery !== null && filteredMembers.length > 0;
  const activeIndex = Math.min(activeMention, Math.max(filteredMembers.length - 1, 0));
  const optionId = (i: number) => `${mentionListId}-option-${i}`;

  const handleSelectMention = (memberName: string) => {
    if (mentionIndex !== -1) {
      const textBeforeAt = content.slice(0, mentionIndex);
      const textAfterCursor = content.slice(textareaRef.current?.selectionStart || content.length);
      const inserted = `${textBeforeAt}@${memberName} `;
      setContent(`${inserted}${textAfterCursor}`);
      setMentionQuery(null);
      setMentionIndex(-1);
      textareaRef.current?.focus();
      pendingCaret.current = inserted.length; // right after the inserted name
    }
  };

  // QA-11: Up/Down move, Enter or Tab selects, Escape closes. With the list
  // closed, every key behaves normally (Enter adds a new line).
  const handleMentionKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!mentionOpen) return;
    const n = filteredMembers.length;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveMention((activeIndex + 1) % n);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveMention((activeIndex - 1 + n) % n);
    } else if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
      e.preventDefault();
      handleSelectMention(filteredMembers[activeIndex].name);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setMentionQuery(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;

    // Optimistic: clear the box right away; the comment appears at once and
    // the text is restored if saving fails.
    const text = content.trim();
    setContent("");
    setMentionQuery(null);
    createComment(
      { json: { taskId, content: text } },
      { onError: () => setContent(text) }
    );
  };

  const handleEdit = (commentId: string, currentContent: string) => {
    setEditingId(commentId);
    setEditContent(currentContent);
  };

  const handleUpdate = (commentId: string) => {
    if (!editContent.trim()) return;

    updateComment(
      {
        param: { commentId },
        json: { content: editContent.trim() },
      },
      {
        onSuccess: () => {
          setEditingId(null);
          setEditContent("");
        },
      }
    );
  };

  const handleDelete = async (commentId: string) => {
    if (await confirmDelete()) {
      deleteComment({ param: { commentId } });
    }
  };

  if (isLoading) {
    return (
      <Card className="w-full h-full border-none shadow-none mt-4 lg:col-span-2">
        <CardHeader className="flex flex-row items-center gap-x-4 p-7 space-y-0">
          <CardTitle>Discussions</CardTitle>
        </CardHeader>
        <CardContent className="p-7 pt-0">
          <div className="animate-pulse space-y-4">
            <div className="h-10 bg-muted rounded w-full" />
            <div className="h-10 bg-muted rounded w-full" />
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full h-full border-none shadow-none mt-4 lg:col-span-2 relative overflow-visible">
      <CardHeader className="flex flex-row items-center gap-x-4 p-7 space-y-0">
        <CardTitle>Discussions</CardTitle>
      </CardHeader>
      <div className="px-7">
        <DottedSeparator />
      </div>
      <CardContent className="p-7 space-y-6">
        <ConfirmDeleteDialog />
        {readOnly ? (
          <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">You can read the discussion. Your role in this project does not include commenting.</p>
        ) : (
        <form onSubmit={handleSubmit} className="flex gap-x-4 items-start relative">
          <div className="flex-1 space-y-2 relative">
            <Textarea
              ref={textareaRef}
              placeholder="Write a comment... (use @ to mention)"
              aria-label="Write a comment"
              value={content}
              onChange={handleContentChange}
              onKeyDown={handleMentionKeyDown}
              className="min-h-[80px] resize-y"
              disabled={isCreating}
              role="combobox"
              aria-autocomplete="list"
              aria-haspopup="listbox"
              aria-expanded={mentionOpen}
              aria-controls={mentionOpen ? mentionListId : undefined}
              aria-activedescendant={mentionOpen ? optionId(activeIndex) : undefined}
            />
            {mentionOpen && (
              <div id={mentionListId} className="absolute top-full left-0 mt-1 w-64 bg-popover text-popover-foreground border rounded-md shadow-lg z-50 overflow-hidden" role="listbox" aria-label="Mention a member">
                {filteredMembers.map((member, i) => (
                  <button
                    type="button"
                    role="option"
                    id={optionId(i)}
                    aria-selected={i === activeIndex}
                    tabIndex={-1}
                    key={member.$id}
                    className={`w-full px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none cursor-pointer flex min-w-0 items-center gap-x-2 ${i === activeIndex ? "bg-accent text-accent-foreground" : ""}`}
                    // Keep focus (and the caret) in the text box.
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActiveMention(i)}
                    onClick={() => handleSelectMention(member.name)}
                  >
                    <Avatar className="w-6 h-6">
                      <AvatarFallback className="text-[10px] bg-muted">
                        {member.name?.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <span className="min-w-0 truncate font-medium">{member.name}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="flex justify-end">
              <Button disabled={!content.trim() || isCreating} size="sm">
                {isCreating ? "Posting..." : "Comment"}
                <Send className="w-4 h-4 ml-2" />
              </Button>
            </div>
          </div>
        </form>
        )}

        <div className="space-y-4 mt-6">
          {comments?.documents?.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              No comments yet. Start the conversation!
            </p>
          ) : (
            comments?.documents?.map((comment: Comment) => (
              <div key={comment.$id} className={`flex gap-x-4 ${isPendingComment(comment) ? "opacity-60" : ""}`}>
                <Avatar className="w-8 h-8">
                  <AvatarFallback className="text-xs bg-primary text-primary-foreground font-semibold">
                    {comment.authorName?.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 space-y-1">
                  <div className="flex items-center gap-x-2">
                    <p className="text-sm font-medium">{comment.authorName}</p>
                    <p className="text-xs text-muted-foreground">
                      {isPendingComment(comment)
                        ? "Posting…"
                        : formatDistanceToNow(new Date(comment.$createdAt), { addSuffix: true })}
                      {comment.isEdited && " (edited)"}
                    </p>
                  </div>

                  {editingId === comment.$id ? (
                    <div className="space-y-2 mt-2">
                      <Textarea
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="min-h-[60px]"
                        disabled={isUpdating}
                      />
                      <div className="flex gap-x-2 justify-end">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setEditingId(null)}
                          disabled={isUpdating}
                        >
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => handleUpdate(comment.$id)}
                          disabled={!editContent.trim() || isUpdating}
                        >
                          Save
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-sm whitespace-pre-wrap group relative bg-muted/40 p-3 rounded-lg border">
                      {comment.content.split(/(@\w+\s?\w*)/g).map((part: string, i: number) =>
                        part.startsWith('@') ? <span key={i} className="text-primary font-semibold">{part}</span> : part
                      )}
                      {/* Actions: on hover or keyboard focus; not for unsaved comments */}
                      {/* Only the author can edit or delete (the API enforces the same rule). */}
                      {comment.authorId === currentUser?.$id && (
                      <div className={`absolute top-2 right-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition flex items-center bg-background shadow-sm border rounded-md ${isPendingComment(comment) ? "hidden" : ""}`}>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          aria-label="Edit comment"
                          onClick={() => handleEdit(comment.$id, comment.content)}
                        >
                          <Edit2 className="w-3.5 h-3.5 text-muted-foreground" aria-hidden />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => handleDelete(comment.$id)}
                          disabled={isDeleting}
                          aria-label="Delete comment"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden />
                        </Button>
                      </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
};
