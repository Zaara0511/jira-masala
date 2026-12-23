import { useState, type JSX } from "react";

import { Button, type ButtonProps } from "@/components/ui/button";
import { ResponsiveModal } from "@/components/responsive-modal";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const useConfirm = (
  title: string,
  message: string,
  variant: ButtonProps["variant"] = "primary",
  labels: { confirm?: string; cancel?: string } = {},
): [() => JSX.Element, () => Promise<unknown>] => {
  const [promise, setPromise] = useState<{ resolve: (value: boolean) => void } | null>(null);

  const confirm = () => {
    return new Promise((resolve) => {
      setPromise({ resolve });
    });
  };

  const handleClose = () => {
    setPromise(null);
  };

  const handleConfirm = () => {
    promise?.resolve(true);
    handleClose();
  };

  const handleCancel = () => {
    promise?.resolve(false);
    handleClose();
  };

  const ConfirmationDialog = () => (
    // Closing it any other way (Escape, outside) counts as Cancel.
    <ResponsiveModal open={promise !== null} onOpenChange={(open) => !open && handleCancel()} title={title} description={message}>
      <Card className="w-full h-full border-none shadow-none">
        <CardContent className="pt-8">
          <CardHeader className="p-0">
            {/* Long names wrap inside the dialog. */}
            <CardTitle className="[overflow-wrap:anywhere]">{title}</CardTitle>
            <CardDescription className="[overflow-wrap:anywhere]">{message}</CardDescription>
          </CardHeader>
          <div className="pt-4 w-full flex flex-col gap-y-2 lg:flex-row gap-x-2 items-center justify-end">
            <Button onClick={handleCancel} variant="outline" className="w-full lg:w-auto">
              {labels.cancel ?? "Cancel"}
            </Button>
            <Button onClick={handleConfirm} variant={variant} className="w-full lg:w-auto">
              {labels.confirm ?? "Confirm"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </ResponsiveModal>
  );

  return [ConfirmationDialog, confirm];
};
