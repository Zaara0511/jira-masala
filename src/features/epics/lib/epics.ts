/** Epic rules shared by the API and the UI (pure, no I/O). */

export const EPIC_NAME_MAX = 64;
export const EPIC_STORIES_MAX = 100;

/** A fixed palette: only these names are stored, never free CSS. */
export const EPIC_COLORS = ["blue", "green", "amber", "orange", "red", "pink", "violet", "teal"] as const;
export type EpicColor = (typeof EPIC_COLORS)[number];

// Full class names, so Tailwind keeps them.
const CLASS: Record<EpicColor, string> = {
  blue: "bg-blue-500",
  green: "bg-green-600",
  amber: "bg-amber-500",
  orange: "bg-orange-500",
  red: "bg-red-500",
  pink: "bg-pink-500",
  violet: "bg-violet-500",
  teal: "bg-teal-500",
};

export const EPIC_COLOR_LABEL: Record<EpicColor, string> = {
  blue: "Blue", green: "Green", amber: "Amber", orange: "Orange", red: "Red", pink: "Pink", violet: "Violet", teal: "Teal",
};

export const isEpicColor = (value: unknown): value is EpicColor => typeof value === "string" && (EPIC_COLORS as readonly string[]).includes(value);

export const epicColorClass = (value: unknown) => CLASS[isEpicColor(value) ? value : EPIC_COLORS[0]];

/** By name, case-insensitively. */
export const sortEpics = <T extends { name: string }>(epics: T[]) => [...epics].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

/** Filter value for stories without an epic. */
export const NO_EPIC = "none";
