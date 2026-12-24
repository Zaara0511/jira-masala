import { useId } from "react";

import { cn } from "@/lib/utils";

/**
 * The Jira-Masala logo, inlined so the "Jira" half follows the text colour
 * (dark on light, light on dark). As an <img> the SVG could not see the
 * page's dark mode, and the dark wordmark vanished on dark backgrounds.
 */
export const Logo = ({ className, title = "Jira-Masala" }: { className?: string; title?: string }) => {
  // Unique gradient IDs: several logos can be on one page (sidebar + sheet).
  const id = useId().replace(/:/g, "");
  const blue = `jm-blue-${id}`;
  const spice = `jm-spice-${id}`;
  return (
    <svg
      viewBox="0 0 180 44"
      fill="none"
      role="img"
      aria-label={title}
      className={cn("h-12 w-auto text-slate-900 dark:text-slate-50", className)}
    >
      <defs>
        <linearGradient id={blue} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id={spice} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FB923C" />
          <stop offset="50%" stopColor="#EA580C" />
          <stop offset="100%" stopColor="#DC2626" />
        </linearGradient>
      </defs>
      <g transform="translate(6, 4)">
        <path
          d="M17.8 4.2C17.2 3.6 16.2 3.6 15.6 4.2L4.6 15.2C4.0 15.8 4.0 16.8 4.6 17.4L15.6 28.4C16.2 29.0 17.2 29.0 17.8 28.4C18.4 27.8 18.4 26.8 17.8 26.2L8.2 16.6C7.8 16.2 7.8 15.6 8.2 15.2L17.8 5.6C18.4 5.0 18.4 4.8 17.8 4.2Z"
          fill={`url(#${blue})`}
        />
        <path
          d="M21.2 9.2C20.6 8.6 19.6 8.6 19.0 9.2L12.4 15.8C11.8 16.4 11.8 17.4 12.4 18.0L21.2 26.8C21.8 27.4 22.8 27.4 23.4 26.8C24.0 26.2 24.0 25.2 23.4 24.6L16.2 17.4C15.8 17.0 15.8 16.4 16.2 16.0L21.2 11.0C21.8 10.4 21.8 9.8 21.2 9.2Z"
          fill={`url(#${spice})`}
        />
        <circle cx="27" cy="7" r="3.2" fill={`url(#${spice})`} />
      </g>
      <text
        x="46"
        y="28.5"
        fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
        fontSize="20"
        fontWeight="800"
        letterSpacing="-0.03em"
      >
        <tspan fill="currentColor">Jira</tspan>
        <tspan fill="#EA580C">-</tspan>
        <tspan fill={`url(#${spice})`}>Masala</tspan>
      </text>
    </svg>
  );
};
