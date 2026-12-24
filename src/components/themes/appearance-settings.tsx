"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DottedSeparator } from "@/components/dotted-separator";

import { ThemeOptions } from "./theme-picker";

/**
 * Settings → Appearance → Themes. A personal choice: it changes only this
 * browser's look, for this user, and never the workspace or its data.
 */
export function AppearanceSettings() {
  return (
    <Card className="w-full h-full border-none shadow-none" id="appearance">
      <CardHeader className="p-7">
        <CardTitle className="text-xl font-bold">Appearance</CardTitle>
        <p className="text-sm text-muted-foreground">
          Personal to you, saved in this browser. It does not change the workspace for anyone else.
        </p>
      </CardHeader>
      <div className="px-7">
        <DottedSeparator />
      </div>
      <CardContent className="p-7">
        <h3 className="mb-3 text-base font-semibold">Themes</h3>
        <ThemeOptions />
      </CardContent>
    </Card>
  );
}
