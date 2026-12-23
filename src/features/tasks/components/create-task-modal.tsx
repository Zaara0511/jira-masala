"use client";

import { useRef } from "react";

import { ResponsiveModal } from "@/components/responsive-modal";
import { useConfirm } from "@/hooks/use-confirm";

import { CreateTaskFormWrapper } from "./create-task-form-wrapper";

import { useCreateTaskModal } from "../hooks/use-create-task-modal";

export const CreateTaskModal = () => {
  const { isOpen, setIsOpen, close } = useCreateTaskModal();
  // Kept up to date by the form: is there anything to lose?
  const hasContent = useRef(false);
  const [DiscardDialog, confirmDiscard] = useConfirm(
    "Discard this story?",
    "What you typed and chose in this form will be lost.",
    "destructive",
    { confirm: "Discard", cancel: "Keep editing" },
  );

  // Escape, clicking outside, the close button and Cancel all come here.
  const requestClose = async () => {
    if (hasContent.current && !(await confirmDiscard())) return;
    hasContent.current = false;
    close();
  };

  return (
    <>
      <ResponsiveModal open={isOpen} onOpenChange={(open) => (open ? setIsOpen(true) : void requestClose())} title="Create a story">
        <CreateTaskFormWrapper
          onCancel={() => void requestClose()}
          onCreated={() => {
            hasContent.current = false;
            close();
          }}
          onContentChange={(value) => {
            hasContent.current = value;
          }}
        />
      </ResponsiveModal>
      <DiscardDialog />
    </>
  );
};
