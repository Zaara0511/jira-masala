"use client";

import dynamic from "next/dynamic";

import { cn } from "@/lib/utils";
import type { ThemeId } from "@/lib/themes";

import { useAppTheme } from "./theme-context";

/**
 * Where artwork may appear. At most three pieces show on one screen
 * (sidebar foot, page header, and one empty state); never behind text, over
 * controls or inside dense lists.
 */
export type ArtSlot = "header" | "sidebar-foot" | "empty" | "login" | "celebrate";

type ArtComponent = React.ComponentType<{ slot: ArtSlot; className?: string }>;

// Each theme's artwork is a separate chunk, loaded only while it is active.
const ART: Partial<Record<ThemeId, ArtComponent>> = {
  "sweet-shop": dynamic(() => import("./art/sweet-shop"), { ssr: false }),
  "garden-journal": dynamic(() => import("./art/garden-journal"), { ssr: false }),
  "scrapbook-archive": dynamic(() => import("./art/scrapbook-archive"), { ssr: false }),
  "creative-studio": dynamic(() => import("./art/creative-studio"), { ssr: false }),
};

/** Minimal decorations keep the empty-state and login scenes, and drop the small doodles. */
const MINIMAL_SLOTS: ArtSlot[] = ["empty", "login", "celebrate"];

const SLOT_CLASS: Record<ArtSlot, string> = {
  header: "hidden md:block size-10 shrink-0 jm-art-enter",
  "sidebar-foot": "mx-auto mb-2 block h-14 w-16 jm-art-enter jm-art-idle",
  empty: "mx-auto block h-28 w-36",
  login: "size-16 jm-art-enter",
  celebrate: "size-12",
};

export function ThemeArt({ slot, className }: { slot: ArtSlot; className?: string }) {
  const { theme, decor } = useAppTheme();
  const Art = ART[theme];
  if (!Art || decor === "off") return null;
  if (decor === "minimal" && !MINIMAL_SLOTS.includes(slot)) return null;
  return (
    <span data-theme-art={slot} className="contents">
      <Art slot={slot} className={cn(SLOT_CLASS[slot], className)} />
    </span>
  );
}
