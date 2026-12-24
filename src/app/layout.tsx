import type { Metadata } from "next";
import { Inter } from "next/font/google";

import { cn } from "@/lib/utils";
import { Toaster } from "@/components/ui/sonner";
import { QueryProvider } from "@/components/query-provider";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { ThemeProvider } from "@/components/theme-provider";
import { AppThemeProvider } from "@/components/themes/theme-context";
import { ThemePicker } from "@/components/themes/theme-picker";
import { themeFontVariables } from "@/lib/theme-fonts";
import { themeBootScript } from "@/lib/themes";
import { parseOrigin } from "@/lib/public-url";

import "./globals.css";
import "@/styles/themes/shared.css";
import "@/styles/themes/sweet-shop.css";
import "@/styles/themes/garden-journal.css";
import "@/styles/themes/scrapbook-archive.css";
import "@/styles/themes/creative-studio.css";

// The variable lets the theme picker preview Original's type; it changes nothing else.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

/** NEXT_PUBLIC_APP_URL's origin (path dropped), or undefined when unset or invalid. */
function appOrigin(): URL | undefined {
  const url = parseOrigin(process.env.NEXT_PUBLIC_APP_URL);
  return url ? new URL(url.origin) : undefined;
}

export const metadata: Metadata = {
  // Absolute URLs for the social preview (src/app/opengraph-image.png).
  // Unset or invalid: Next.js falls back to localhost and warns at build time.
  metadataBase: appOrigin(),
  title: "Jira-Masala",
  description: "Spicy, fast, and modern project management",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className={cn(themeFontVariables, inter.variable)}>
      <head>
        {/* Sets data-theme/data-decor before first paint (no flash). See docs/themes-plan.md. */}
        <script dangerouslySetInnerHTML={{ __html: themeBootScript() }} />
      </head>
      <body
        className={cn(inter.className, "antialiased min-h-screen")}
      >
        <ThemeProvider>
          <AppThemeProvider>
            <NuqsAdapter>
              <QueryProvider>
                <Toaster />
                {children}
                <ThemePicker />
              </QueryProvider>
            </NuqsAdapter>
          </AppThemeProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
