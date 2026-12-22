import {
  Bricolage_Grotesque,
  Caveat,
  DM_Sans,
  Figtree,
  Fraunces,
  Gochi_Hand,
  Instrument_Sans,
  Instrument_Serif,
  Newsreader,
  Reenie_Beanie,
  Work_Sans,
} from "next/font/google";

/**
 * Fonts for the artistic themes. preload: false, and each face is used only
 * inside its theme's selectors (src/styles/themes/*.css), so the browser
 * downloads a theme's font files only while that theme is active. Original
 * keeps Inter, set in the root layout.
 */
// Sweet Shop
const sweetHeading = Fraunces({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-sweet-heading", axes: ["SOFT", "opsz"] });
const sweetBody = DM_Sans({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-sweet-body" });
const sweetAccent = Gochi_Hand({ subsets: ["latin"], preload: false, display: "swap", weight: "400", variable: "--font-sweet-accent" });

// Garden Journal
const gardenHeading = Newsreader({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-garden-heading", style: ["normal", "italic"] });
const gardenBody = Figtree({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-garden-body" });
const gardenAccent = Caveat({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-garden-accent" });

// Scrapbook Archive
const archiveHeading = Instrument_Serif({ subsets: ["latin"], preload: false, display: "swap", weight: "400", style: ["normal", "italic"], variable: "--font-archive-heading" });
const archiveBody = Instrument_Sans({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-archive-body" });
const archiveAccent = Reenie_Beanie({ subsets: ["latin"], preload: false, display: "swap", weight: "400", variable: "--font-archive-accent" });

// Creative Studio (no handwriting)
const studioHeading = Bricolage_Grotesque({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-studio-heading" });
const studioBody = Work_Sans({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-studio-body" });

/** CSS variable classes for <html>. Defining a variable downloads nothing. */
export const themeFontVariables = [
  sweetHeading, sweetBody, sweetAccent,
  gardenHeading, gardenBody, gardenAccent,
  archiveHeading, archiveBody, archiveAccent,
  studioHeading, studioBody,
].map((f) => f.variable).join(" ");
