"use client";

import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { Lightbulb, RotateCcw, X } from "lucide-react";

import { celebrateStoryDone } from "@/components/themes/celebrate";
import { useAppTheme } from "@/components/themes/theme-context";
import { Button } from "@/components/ui/button";
import { TaskStatus } from "@/features/tasks/types";
import { localDateToKey } from "@/lib/dates";

import {
  COLUMN_LABEL,
  canAddStory,
  demoPlan,
  demoReducer,
  demoRisks,
  initialDemoState,
  type DemoDraft,
} from "../../lib/demo-store";
import { BestNextPanel, DemoBadge, RisksPanel } from "../demo-panels";
import { DemoBoard } from "./demo-board";
import { DemoCreate } from "./demo-create";
import { DemoThemes } from "./demo-themes";

type HintStep = "drag" | "create" | "theme" | "done";

const HINT: Record<Exclude<HintStep, "done">, string> = {
  drag: "Try dragging a card to Done (or use its ⇄ button). Watch Asha's best next story change.",
  create: "Now create a story: click an example idea below the board.",
  theme: "Last one: pick a theme at the top. Your saved theme stays the same.",
};

/**
 * The interactive homepage demo. All state is in this component: nothing is
 * fetched, sent or saved. Loaded as its own chunk by DemoLoader.
 */
export default function DemoApp() {
  const [state, dispatch] = useReducer(demoReducer, undefined, () => initialDemoState(localDateToKey(new Date())));
  const [hint, setHint] = useState<HintStep>("drag");
  const [hintHidden, setHintHidden] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const { clearPreview } = useAppTheme();

  // Leaving the page (any route change unmounts this) shows the saved theme again.
  useEffect(() => () => clearPreview(), [clearPreview]);

  const plan = useMemo(() => demoPlan(state), [state]);
  const risks = useMemo(() => demoRisks(state), [state]);
  const best = state.stories.find((s) => s.id === plan.best?.$id) ?? null;

  const onMove = useCallback(
    (id: string, status: TaskStatus, index: number) => {
      const story = state.stories.find((s) => s.id === id);
      if (!story) return;
      const next = demoReducer(state, { type: "move", id, status, index });
      dispatch({ type: "move", id, status, index });
      if (story.status !== status) {
        const nextBest = demoPlan(next).best;
        setAnnouncement(`Moved ${story.name} to ${COLUMN_LABEL[status]}. Best next story: ${nextBest ? nextBest.name : "none"}.`);
        if (status === TaskStatus.DONE) {
          celebrateStoryDone();
          setHint((h) => (h === "drag" ? "create" : h));
        }
      }
    },
    [state],
  );

  const onCreate = useCallback((draft: DemoDraft) => {
    dispatch({ type: "create", draft });
    setAnnouncement(`Added ${draft.name.trim()} to To do.`);
    setHint((h) => (h === "create" || h === "drag" ? "theme" : h));
  }, []);

  const reset = () => {
    dispatch({ type: "reset" });
    clearPreview();
    setHint("drag");
    setHintHidden(false);
    setAnnouncement("Demo reset to the sample board.");
  };

  return (
    <div data-demo-live>
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 sm:px-4">
        <DemoBadge />
        <div className="flex flex-wrap items-center gap-2">
          <DemoThemes onPick={() => setHint((h) => (h === "theme" ? "done" : h))} />
          <Button variant="outline" size="sm" onClick={reset}>
            <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
            Reset
          </Button>
        </div>
      </div>

      {hint !== "done" && !hintHidden && (
        <div className="mx-3 mt-3 flex items-start gap-2 rounded-md border border-dashed border-[hsl(var(--chart-1))] bg-[hsl(var(--chart-1)/0.08)] px-3 py-2 text-sm sm:mx-4" data-demo-hint>
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-[hsl(var(--chart-1))]" aria-hidden />
          <p className="min-w-0 flex-1">{HINT[hint]}</p>
          <button
            type="button"
            onClick={() => setHintHidden(true)}
            aria-label="Hide hint"
            className="shrink-0 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      <div className="grid gap-4 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-3">
          <DemoBoard state={state} onMove={onMove} />
          <DemoCreate today={state.today} canAdd={canAddStory(state)} onCreate={onCreate} />
        </div>
        <div className="grid content-start gap-3 md:grid-cols-2 xl:grid-cols-1">
          <BestNextPanel plan={plan} story={best} />
          <RisksPanel risks={risks} />
        </div>
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
