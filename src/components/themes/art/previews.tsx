"use client";

import type { ThemeId } from "@/lib/themes";

import { Asterisk } from "./creative-studio";
import { Sprig } from "./garden-journal";
import { PostageStamp } from "./scrapbook-archive";
import { Cherries } from "./sweet-shop";

/**
 * The one doodle in each theme's picker miniature. Loaded only while the
 * picker is open. Original has no artwork.
 */
export default function PreviewDoodle({ theme, className }: { theme: ThemeId; className?: string }) {
  switch (theme) {
    case "sweet-shop":
      return <Cherries className={className} />;
    case "garden-journal":
      return <Sprig className={className} />;
    case "scrapbook-archive":
      return <PostageStamp className={className} />;
    case "creative-studio":
      return <Asterisk className={className} />;
    default:
      return null;
  }
}
