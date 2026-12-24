"use client";

import dynamic from "next/dynamic";
import { Check, Monitor, Moon, Palette, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useMedia } from "react-use";

import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { DECOR_LEVELS, THEMES, type DecorLevel, type ThemeDefinition } from "@/lib/themes";

import { ThemeCelebration } from "./celebrate";
import { useAppTheme } from "./theme-context";

// Preview doodles load only while the picker is open.
const PreviewDoodle = dynamic(() => import("./art/previews"), { ssr: false });

/** The sidebar entry, styled like the navigation links above it. */
export function ThemesButton() {
  const { setPickerOpen, pickerOpen } = useAppTheme();
  return (
    <button
      type="button"
      onClick={() => setPickerOpen(true)}
      aria-haspopup="dialog"
      aria-expanded={pickerOpen}
      className="flex w-full items-center gap-2.5 rounded-md p-2.5 font-medium text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Palette className="size-5" aria-hidden />
      Themes
    </button>
  );
}

const DECOR_LABEL: Record<DecorLevel, string> = { full: "Full", minimal: "Minimal", off: "Off" };

const SEGMENT_LABEL =
  "flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 text-sm font-medium text-muted-foreground transition peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring";

const MODES = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
] as const;

/** Original's Light / Dark / System. The artistic themes each have a fixed mode. */
function OriginalMode() {
  const { theme, setTheme } = useTheme();
  const current = theme ?? "system";
  return (
    <fieldset data-original-mode>
      <legend className="mb-2 text-sm font-medium">Light or dark</legend>
      <div className="inline-flex flex-wrap rounded-md border p-0.5">
        {MODES.map(({ value, label, Icon }) => (
          <div key={value} className="relative">
            <input
              type="radio"
              name="original-mode"
              id={`original-mode-${value}`}
              value={value}
              checked={current === value}
              onChange={() => setTheme(value)}
              className="peer sr-only"
            />
            <label htmlFor={`original-mode-${value}`} className={SEGMENT_LABEL}>
              <Icon className="size-4" aria-hidden />
              {label}
            </label>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

/** A miniature of the app in a theme: sidebar, two story cards, a button and one doodle. */
function Miniature({ theme }: { theme: ThemeDefinition }) {
  if (!theme.ready) {
    return (
      <div aria-hidden className="flex h-28 items-center justify-center rounded-md border border-dashed bg-muted text-xs font-medium text-muted-foreground">
        In progress
      </div>
    );
  }
  return (
    <div
      data-theme-scope={theme.id}
      aria-hidden
      className="jm-mini relative flex h-28 overflow-hidden rounded-md border bg-background text-foreground"
    >
      <div className="jm-mini-sidebar flex w-[30%] flex-col gap-1.5 p-2">
        <span className="jm-mini-nav jm-mini-nav-active h-2.5 rounded-sm" />
        <span className="jm-mini-nav h-2 w-4/5 rounded-sm" />
        <span className="jm-mini-nav h-2 w-3/5 rounded-sm" />
      </div>
      <div className="flex flex-1 flex-col gap-1 p-2">
        <span className="jm-mini-title text-[11px] font-semibold leading-none">Home</span>
        <div className="jm-mini-card flex items-center gap-1 rounded-sm border bg-card px-1.5 py-1">
          <span className="h-1.5 flex-1 rounded-full bg-foreground/70" />
          <span className="jm-mini-badge h-1.5 w-5 rounded-full" />
        </div>
        <div className="jm-mini-card flex items-center gap-1 rounded-sm border bg-card px-1.5 py-1">
          <span className="h-1.5 w-1/2 rounded-full bg-foreground/70" />
          <span className="jm-mini-badge jm-mini-badge-2 ml-auto h-1.5 w-4 rounded-full" />
        </div>
        <span className="jm-mini-button mt-auto self-start rounded-md bg-primary px-2 py-0.5 text-[9px] font-semibold text-primary-foreground">
          New
        </span>
      </div>
      <PreviewDoodle theme={theme.id} className="absolute bottom-1 right-1 size-9" />
    </div>
  );
}

export function ThemeOptions() {
  const { theme: active, setTheme, decor, setDecor } = useAppTheme();

  return (
    <div className="flex flex-col gap-5">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Theme</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {THEMES.map((t) => {
            const isActive = t.id === active;
            const inputId = `theme-option-${t.id}`;
            const descId = `${inputId}-desc`;
            return (
              <div key={t.id} className="relative">
                <input
                  type="radio"
                  name="app-theme"
                  id={inputId}
                  value={t.id}
                  checked={isActive}
                  disabled={!t.ready}
                  onChange={() => setTheme(t.id)}
                  aria-describedby={descId}
                  className="peer sr-only"
                />
                <label
                  htmlFor={inputId}
                  className={cn(
                    "jm-option block cursor-pointer rounded-lg border bg-card p-3 text-card-foreground transition",
                    "peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2",
                    "hover:border-foreground/30",
                    isActive && "border-primary ring-1 ring-primary",
                    !t.ready && "cursor-not-allowed opacity-60 hover:border-border",
                  )}
                >
                  <Miniature theme={t} />
                  <span className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-semibold">{t.name}</span>
                    {isActive && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
                        <Check className="size-3" aria-hidden />
                        Active
                      </span>
                    )}
                    {!t.ready && <span className="text-xs font-medium text-muted-foreground">Coming soon</span>}
                  </span>
                  <span id={descId} className="mt-0.5 block text-sm text-muted-foreground">
                    {t.description}
                    {t.mode === "dark" && " Always dark."}
                    {t.mode === null && " Follows Light or Dark."}
                  </span>
                  <span className="mt-2 flex gap-1.5" aria-hidden>
                    {t.swatches.map((c) => (
                      <span key={c} className="size-5 rounded-full border border-black/15" style={{ backgroundColor: c }} />
                    ))}
                  </span>
                </label>
              </div>
            );
          })}
        </div>
      </fieldset>

      {active === "original" && <OriginalMode />}

      <fieldset>
        <legend className="mb-1 text-sm font-medium">Decorations</legend>
        <p className="mb-2 text-sm text-muted-foreground">Drawings and paper textures in artistic themes.</p>
        <div className="inline-flex flex-wrap rounded-md border p-0.5">
          {DECOR_LEVELS.map((level) => (
            <div key={level} className="relative">
              <input
                type="radio"
                name="app-decor"
                id={`decor-${level}`}
                value={level}
                checked={decor === level}
                onChange={() => setDecor(level)}
                className="peer sr-only"
              />
              <label htmlFor={`decor-${level}`} className={SEGMENT_LABEL}>
                {DECOR_LABEL[level]}
              </label>
            </div>
          ))}
        </div>
      </fieldset>

      {active !== "original" && (
        <Button variant="outline" onClick={() => setTheme("original")} className="self-start">
          Back to Original
        </Button>
      )}
    </div>
  );
}

/** Side panel on desktop, bottom sheet on mobile. Mounted once, in the root layout. */
export function ThemePicker() {
  const { pickerOpen, setPickerOpen } = useAppTheme();
  const isDesktop = useMedia("(min-width: 1024px)", true);
  const description = "Change colours, type and drawings. Your layout stays the same. Saved in this browser.";

  return (
    <>
      <ThemeCelebration />
      {isDesktop ? (
        <Sheet open={pickerOpen} onOpenChange={setPickerOpen}>
          <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
            <SheetHeader className="mb-4">
              <SheetTitle>Themes</SheetTitle>
              <SheetDescription>{description}</SheetDescription>
            </SheetHeader>
            <ThemeOptions />
          </SheetContent>
        </Sheet>
      ) : (
        <Drawer open={pickerOpen} onOpenChange={setPickerOpen}>
          <DrawerContent className="max-h-[88vh]">
            <DrawerHeader className="text-left">
              <DrawerTitle>Themes</DrawerTitle>
              <DrawerDescription>{description}</DrawerDescription>
            </DrawerHeader>
            <div className="overflow-y-auto px-4 pb-6">
              <ThemeOptions />
            </div>
          </DrawerContent>
        </Drawer>
      )}
    </>
  );
}
