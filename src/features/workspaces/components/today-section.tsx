"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { ArrowRight, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ThemeArt } from "@/components/themes/theme-art";
import { useCurrent } from "@/features/auth/api/use-current";
import { useCurrentMember } from "@/features/members/api/use-current-member";
import { useGetTasks } from "@/features/tasks/api/use-get-tasks";
import type { PopulatedTask } from "@/features/tasks/types";
import { dueDateToLocalDate, localDateToKey } from "@/lib/dates";
import { fullDay, shortDay } from "@/lib/due-format";
import { firstName, greetingFor, planToday } from "@/lib/today-plan";

// The local hour, read only in the browser. The server snapshot is null, so the
// server and the first client render agree (no hydration error) and the
// greeting appears once, already right (no flash of the wrong one).
const subscribeToClock = (onChange: () => void) => {
  const id = window.setInterval(onChange, 30_000);
  return () => window.clearInterval(id);
};
const useLocalHour = () => useSyncExternalStore(subscribeToClock, () => new Date().getHours(), () => null);
// Today's date key changes at midnight; re-read with the hour.
const useTodayKey = () => useSyncExternalStore(subscribeToClock, () => localDateToKey(new Date()), () => null);

function Greeting() {
  const hour = useLocalHour();
  const { data: user } = useCurrent();
  const name = firstName(user?.name);
  return (
    <h2 className="min-h-8 text-xl font-semibold leading-8 [overflow-wrap:anywhere] sm:text-2xl" data-today-greeting>
      {hour === null ? <span className="sr-only">Hello</span> : name ? `${greetingFor(hour)}, ${name}` : greetingFor(hour)}
    </h2>
  );
}

function dueShort(story: PopulatedTask) {
  const day = dueDateToLocalDate(story.dueDate);
  return day ? { short: `Due ${shortDay(day)}`, full: `Due ${fullDay(day)}` } : null;
}

/** "Project · Due Dec 24", each part shortening on its own. */
function StoryMeta({ story }: { story: PopulatedTask }) {
  const due = dueShort(story);
  const project = story.project?.name ?? "No project";
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="min-w-0 truncate" title={project}>{project}</span>
      {due && (
        <>
          <span aria-hidden>·</span>
          <span className="shrink-0 whitespace-nowrap" title={due.full}>
            <span aria-hidden>{due.short}</span>
            <span className="sr-only">{due.full}</span>
          </span>
        </>
      )}
    </span>
  );
}

export function TodaySection({ workspaceId }: { workspaceId: string }) {
  const today = useTodayKey();
  const member = useCurrentMember({ workspaceId });
  const memberId = member.data?.$id;
  const tasks = useGetTasks({ workspaceId, assigneeId: memberId, enabled: !!memberId });

  const plan = useMemo(
    () => (tasks.data && today ? planToday(tasks.data.documents as PopulatedTask[], today) : null),
    [tasks.data, today],
  );

  const storyHref = (id: string) => `/workspaces/${workspaceId}/tasks/${id}`;
  const myStoriesHref = `/workspaces/${workspaceId}/tasks${memberId ? `?assigneeId=${memberId}` : ""}`;

  let body: React.ReactNode;
  if (member.isError || tasks.isError) {
    body = (
      <p className="mt-3 text-sm text-muted-foreground" role="alert">
        Couldn&apos;t load your stories.{" "}
        <button type="button" className="font-medium text-foreground underline underline-offset-4" onClick={() => { member.refetch(); tasks.refetch(); }}>
          Try again
        </button>
      </p>
    );
  } else if (!plan) {
    body = (
      <div className="mt-3 flex flex-col gap-3" role="status" aria-label="Loading your stories">
        <Skeleton className="h-1.5 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  } else {
    const { best, bestReason, alsoPending, blocked, week } = plan;
    const best_ = best as PopulatedTask | null;
    body = (
      <>
        {week.total > 0 && (
          <div className="mt-3">
            <p className="text-sm text-muted-foreground" id="today-week-label">
              {week.done} of {week.total} due this week done
            </p>
            <div
              role="progressbar"
              aria-labelledby="today-week-label"
              aria-valuemin={0}
              aria-valuemax={week.total}
              aria-valuenow={week.done}
              className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted"
              data-today-progress
            >
              <div className="h-full rounded-full bg-primary" style={{ width: `${(week.done / week.total) * 100}%` }} />
            </div>
          </div>
        )}

        {best_ ? (
          <div className="mt-4 rounded-lg border bg-background p-4" data-best-next>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Best next story</p>
            <p className="mt-1 line-clamp-2 text-base font-semibold [overflow-wrap:anywhere] sm:text-lg" title={best_.name}>
              {best_.name}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              <StoryMeta story={best_} />
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <p className="text-sm font-medium" data-best-reason>{bestReason}</p>
              <Button asChild size="sm">
                <Link href={storyHref(best_.$id)} aria-label={`Open ${best_.name}`}>
                  Open
                  <ArrowRight className="ml-1 size-4" aria-hidden />
                </Link>
              </Button>
            </div>
          </div>
        ) : blocked.length > 0 ? (
          <div className="mt-4 rounded-lg border bg-background p-4" data-today-blocked>
            <p className="flex items-center gap-2 text-sm font-medium">
              <Lock className="size-4 shrink-0" aria-hidden />
              Everything on your list is waiting on other stories.
            </p>
            <ul className="mt-2 flex flex-col gap-1 text-sm">
              {blocked.slice(0, 3).map((s) => (
                <li key={s.$id} className="min-w-0">
                  <Link href={storyHref(s.$id)} className="block truncate rounded-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title={s.name}>
                    {s.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="mt-4 text-center text-sm text-muted-foreground" data-today-empty>
            <ThemeArt slot="empty" />
            <p className="mt-1">Nothing on your plate. Enjoy the quiet.</p>
          </div>
        )}

        {best_ && alsoPending.length > 0 && (
          <div className="mt-4">
            <p className="text-sm font-medium text-muted-foreground">Also pending</p>
            <ul className="mt-1 flex flex-col">
              {(alsoPending as PopulatedTask[]).map((s) => (
                <li key={s.$id} className="min-w-0">
                  <Link
                    href={storyHref(s.$id)}
                    className="flex min-w-0 items-center gap-2 rounded-sm py-1 text-sm text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1 truncate" title={s.name}>{s.name}</span>
                    {dueShort(s) && (
                      <span className="shrink-0 whitespace-nowrap text-xs" title={dueShort(s)!.full}>
                        <span aria-hidden>{dueShort(s)!.short.replace("Due ", "")}</span>
                        <span className="sr-only">, {dueShort(s)!.full}</span>
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {(best_ || blocked.length > 0) && (
          <Link
            href={myStoriesHref}
            className="mt-2 inline-flex items-center gap-1 rounded-sm text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            View all
            <span className="sr-only"> my stories</span>
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </>
    );
  }

  return (
    <section aria-labelledby="today-heading" className="rounded-lg border bg-card p-4 text-card-foreground sm:p-5" data-today>
      <div id="today-heading">
        <Greeting />
      </div>
      {body}
    </section>
  );
}
