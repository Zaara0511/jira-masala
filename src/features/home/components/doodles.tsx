import { cn } from "@/lib/utils";

/**
 * Hand-drawn marks for the homepage. Plain inline SVG (no JavaScript),
 * stroked in currentColor so each theme can colour them. Decorative only:
 * every one is aria-hidden.
 */

type DoodleProps = { className?: string };

/** A wobbly underline for one word of a headline. */
export function Squiggle({ className }: DoodleProps) {
  return (
    <svg viewBox="0 0 220 18" fill="none" aria-hidden className={cn("pointer-events-none", className)} preserveAspectRatio="none">
      <path
        d="M3 12c18-7 30-7 44-2s26 5 40-1 28-7 42-1 27 6 42 0 27-6 46-2"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** A curly arrow that loops once, then points down and to the right. */
export function CurlyArrow({ className }: DoodleProps) {
  return (
    <svg viewBox="0 0 90 80" fill="none" aria-hidden className={cn("pointer-events-none", className)}>
      <path
        d="M8 10c20-6 40 2 38 18-2 14-20 14-20 4 0-12 22-14 32 0 6 9 8 20 6 34"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path d="M54 58l10 10 10-12" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A small chilli: the "masala" in the name. */
export function Chilli({ className }: DoodleProps) {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden className={cn("pointer-events-none", className)}>
      <path
        d="M30 14c-8 0-12 6-14 13s-6 12-10 14c10 2 22-2 27-11 3-6 3-12-3-16z"
        fill="currentColor"
        fillOpacity=".18"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path d="M30 14c1-4 4-7 8-8M28 13c2-1 5 0 6 2" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/** A four-point sparkle. */
export function Sparkle({ className }: DoodleProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={cn("pointer-events-none", className)}>
      <path d="M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

/** A hand-drawn arrow from left to right, for "this becomes that". */
export function RightArrow({ className }: DoodleProps) {
  return (
    <svg viewBox="0 0 80 30" fill="none" aria-hidden className={cn("pointer-events-none", className)}>
      <path d="M4 18c18-6 38-8 66-4" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path d="M60 6l12 8-12 9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A loose hand-drawn circle around a number. */
export function Circled({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("relative inline-flex size-12 shrink-0 items-center justify-center text-xl font-bold", className)}>
      <svg viewBox="0 0 48 48" fill="none" aria-hidden className="absolute inset-0 size-full text-[hsl(var(--chart-1))]">
        <path
          d="M25 4c11 0 19 8 19 19 0 12-9 21-21 21C12 44 4 36 4 25 4 13 13 5 26 6"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
      <span className="relative">{children}</span>
    </span>
  );
}
