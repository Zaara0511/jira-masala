"use client";

import Link from "next/link";
import { useEffect, useState, type ComponentType } from "react";

type LoadState = { status: "waiting" | "loading" } | { status: "ready"; Demo: ComponentType } | { status: "failed" };

/**
 * Shows the server-rendered preview (children) at once, then swaps in the
 * live demo, which is a separate JavaScript chunk fetched when the browser
 * is idle. The homepage works and reads fine before (and without) it. If
 * the chunk cannot load, the preview stays with a short message and the
 * sign-up link keeps working.
 */
export function DemoLoader({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<LoadState>({ status: "waiting" });

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      setState({ status: "loading" });
      import(/* webpackChunkName: "home-demo" */ "./demo/demo-app")
        .then((mod) => {
          if (!cancelled) setState({ status: "ready", Demo: mod.default });
        })
        .catch(() => {
          if (!cancelled) setState({ status: "failed" });
        });
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(load, { timeout: 1500 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(id);
      };
    }
    const id = window.setTimeout(load, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, []);

  if (state.status === "ready") return <state.Demo />;
  return (
    // group/data-state: the preview's status line reads "Loading…" or "Still preview".
    <div className="group" data-state={state.status}>
      {state.status === "failed" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b bg-[hsl(var(--chart-1)/0.1)] px-4 py-2 text-sm" data-demo-failed>
          <span>The live demo couldn&apos;t load. Refresh to try again.</span>
          <Link href="/sign-up" className="font-semibold underline underline-offset-4">
            Or sign up and try the real app
          </Link>
        </div>
      )}
      {children}
    </div>
  );
}
