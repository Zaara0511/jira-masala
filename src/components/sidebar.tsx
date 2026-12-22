import { Logo } from "@/components/logo";
import Link from "next/link";

import { Projects } from "./projects";
import { Navigation } from "./navigation";
import { DottedSeparator } from "./dotted-separator";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { ThemesButton } from "./themes/theme-picker";
import { ThemeArt } from "./themes/theme-art";

export const Sidebar = () => {
  return (
    // data-sidebar: styling hook for the artistic themes.
    <aside data-sidebar className="h-full bg-muted p-4 w-full flex flex-col">
      <div>
        <Link href="/">
          <Logo className="h-12" />
        </Link>
        <DottedSeparator className="my-4" />
        <WorkspaceSwitcher />
        <DottedSeparator className="my-4" />
        <Navigation />
        <DottedSeparator className="my-4" />
        <Projects />
      </div>
      <div className="mt-auto pt-4">
        <ThemeArt slot="sidebar-foot" />
        <ThemesButton />
      </div>
    </aside>
  );
};
