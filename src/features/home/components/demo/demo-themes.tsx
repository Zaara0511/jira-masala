"use client";

import { useId } from "react";

import { useAppTheme } from "@/components/themes/theme-context";
import { THEMES, type ThemeId } from "@/lib/themes";
import { cn } from "@/lib/utils";

/**
 * Preview the five themes on this page. Uses the theme context's preview,
 * which never saves: a signed-in user's saved theme is not changed.
 */
export function DemoThemes({ onPick }: { onPick?: (theme: ThemeId) => void }) {
  const id = useId();
  const { theme, previewTheme } = useAppTheme();
  return (
    <fieldset className="min-w-0" data-demo-themes aria-describedby={`${id}-note`}>
      <legend className="sr-only">Preview a theme (not saved)</legend>
      <div className="flex flex-wrap items-center gap-1">
        {THEMES.filter((t) => t.ready).map((t) => {
          const inputId = `${id}-${t.id}`;
          return (
            <div key={t.id} className="relative">
              <input
                type="radio"
                name={`${id}-theme`}
                id={inputId}
                value={t.id}
                checked={theme === t.id}
                onChange={() => {
                  previewTheme(t.id);
                  onPick?.(t.id);
                }}
                className="peer sr-only"
              />
              <label
                htmlFor={inputId}
                title={t.name}
                className={cn(
                  "flex cursor-pointer items-center gap-1.5 rounded-full border bg-background px-2 py-1 text-xs font-medium transition",
                  "hover:border-foreground/40 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-checked:border-foreground peer-checked:bg-foreground peer-checked:text-background",
                )}
              >
                <span className="flex -space-x-1" aria-hidden>
                  {[t.swatches[0], t.swatches[3], t.swatches[4]].map((c) => (
                    <span key={c} className="size-3 rounded-full border border-black/20" style={{ backgroundColor: c }} />
                  ))}
                </span>
                <span className="sr-only sm:not-sr-only">{t.name}</span>
              </label>
            </div>
          );
        })}
      </div>
      <p id={`${id}-note`} className="sr-only">
        Changes this page only. Your saved theme is not changed.
      </p>
    </fieldset>
  );
}
