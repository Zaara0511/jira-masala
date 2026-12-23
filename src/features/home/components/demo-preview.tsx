import { Sparkles } from "lucide-react";

import { localDateToKey } from "@/lib/dates";

import { DEMO_EXAMPLE_IDEAS, DEMO_QUICK_FILL_NOTE } from "../lib/demo-data";
import { DEMO_COLUMNS, column, demoPlan, demoRisks, dependencySummary, initialDemoState } from "../lib/demo-store";
import { BestNextPanel, COLUMN_CLASS, DemoBadge, DemoBoardFrame, DemoColumnHeader, RisksPanel } from "./demo-panels";
import { DemoCard } from "./demo-card";

/**
 * The demo's first frame, rendered on the server with no JavaScript: the
 * same sample board, best next story and risks the live demo starts with.
 * Visitors see the product at once; the live demo replaces this when its
 * code has loaded (or this stays, with a message, if it cannot load).
 */
export function DemoPreview() {
  const state = initialDemoState(localDateToKey(new Date()));
  const plan = demoPlan(state);
  const best = state.stories.find((s) => s.id === plan.best?.$id) ?? null;

  return (
    <div data-demo-preview>
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 sm:px-4">
        <DemoBadge />
        <p className="text-sm text-muted-foreground">
          <span className="group-data-[state=failed]:hidden">Loading the demo…</span>
          <span className="hidden group-data-[state=failed]:inline">Still preview</span>
        </p>
      </div>
      <div className="grid gap-4 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-3">
          <DemoBoardFrame>
            {DEMO_COLUMNS.map((status) => {
              const stories = column(state, status);
              return (
                <div key={status} className={COLUMN_CLASS} data-kanban-column={status}>
                  <DemoColumnHeader status={status} count={stories.length} />
                  <ul className="min-h-[120px] py-1.5">
                    {stories.map((story) => (
                      <li key={story.id} className="mb-1.5">
                        <DemoCard story={story} dependencies={dependencySummary(state, story)} />
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </DemoBoardFrame>
          {/* Same size as the live demo's create form, so nothing jumps when it loads. */}
          <div aria-hidden className="rounded-lg border bg-card p-3 text-card-foreground">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="flex h-10 flex-1 items-center rounded-md border border-input bg-background px-3 text-sm text-muted-foreground">
                <span className="truncate">Write an idea, for example &quot;Fix login by Friday, urgent&quot;</span>
              </div>
              <span className="inline-flex h-10 items-center justify-center rounded-md bg-primary/10 px-4 text-sm font-semibold">
                <Sparkles className="mr-1.5 size-4" />
                Auto-fill
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Try:</span>
              {DEMO_EXAMPLE_IDEAS.map((example) => (
                <span key={example} className="max-w-full truncate rounded-full border bg-background px-2.5 py-1 text-xs">
                  {example}
                </span>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{DEMO_QUICK_FILL_NOTE}</p>
          </div>
        </div>
        <div className="grid content-start gap-3 md:grid-cols-2 xl:grid-cols-1">
          <BestNextPanel plan={plan} story={best} />
          <RisksPanel risks={demoRisks(state)} />
        </div>
      </div>
    </div>
  );
}
