import { Loader } from "lucide-react";

export const PageLoader = () => {
  return (
    <div className="flex min-h-[50vh] items-center justify-center" role="status" aria-label="Loading">
      <Loader className="size-6 animate-spin text-muted-foreground" aria-hidden />
    </div>
  );
};
