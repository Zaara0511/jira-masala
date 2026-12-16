"use client";

import Link from "next/link";
import { AlertTriangle } from "lucide-react";

import { Button } from "@/components/ui/button";

const ErrorPage = ({ reset }: { error: Error & { digest?: string }; reset: () => void }) => {
  return (
    <div role="alert" className="flex h-screen flex-col items-center justify-center gap-y-4 p-4 text-center">
      <AlertTriangle className="size-6 text-destructive" aria-hidden />
      <div>
        <h1 className="text-base font-semibold">Something went wrong</h1>
        <p className="text-sm text-muted-foreground">This page could not be shown. Trying again often helps.</p>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => reset()}>
          Try again
        </Button>
        <Button variant="secondary" size="sm" asChild>
          <Link href="/">Back to home</Link>
        </Button>
      </div>
    </div>
  );
};

export default ErrorPage;
