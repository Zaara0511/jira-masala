"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

/**
 * Light by default (the design was built for it); dark and "system" are
 * opt-in from the account menu. The choice is kept in localStorage.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      {children}
    </NextThemesProvider>
  );
}
