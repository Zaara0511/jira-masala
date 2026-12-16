import { AlertTriangle, Inbox, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** An error inside a panel, with a retry button when the caller can refetch. */
export const InlineError = ({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) => (
  <div role="alert" className={cn("flex flex-col items-center gap-2 rounded-md border border-dashed p-6 text-center", className)}>
    <AlertTriangle className="size-5 text-destructive" aria-hidden />
    <p className="text-sm text-muted-foreground">{message}</p>
    {onRetry && (
      <Button size="sm" variant="outline" onClick={onRetry}>
        <RotateCw className="mr-2 size-3.5" aria-hidden />
        Try again
      </Button>
    )}
  </div>
);

/** A friendly empty state; `action` is usually a button or link. */
export const EmptyState = ({ title, description, action, icon: Icon = Inbox, className }: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  className?: string;
}) => (
  <div className={cn("flex flex-col items-center gap-1.5 rounded-md border border-dashed p-6 text-center", className)}>
    <Icon className="mb-1 size-5 text-muted-foreground" aria-hidden />
    <p className="text-sm font-medium">{title}</p>
    {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);
