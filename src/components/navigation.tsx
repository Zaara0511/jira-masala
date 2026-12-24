"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Bell, CircleCheck, House, Lightbulb, Settings, Users } from "lucide-react";

import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";

import { cn } from "@/lib/utils";

const routes = [
  { label: "Home", href: "", icon: House },
  { label: "My Stories", href: "/tasks", icon: CircleCheck },
  { label: "Insights", href: "/insights", icon: Lightbulb },
  { label: "Notifications", href: "/notifications", icon: Bell },
  { label: "Activity", href: "/activity", icon: Activity },
  { label: "Members", href: "/members", icon: Users },
  { label: "Settings", href: "/settings", icon: Settings },
];

export const Navigation = () => {
  const workspaceId = useWorkspaceId();
  const pathname = usePathname();

  return (
    <nav aria-label="Workspace">
      <ul className="flex flex-col gap-0.5">
        {routes.map((item) => {
          const fullHref = `/workspaces/${workspaceId}${item.href}`;
          const isActive = pathname === fullHref;
          const Icon = item.icon;

          return (
            <li key={item.href}>
              <Link
                href={fullHref}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-md p-2.5 font-medium text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive && "bg-background text-primary shadow-sm hover:text-primary",
                )}
              >
                <Icon className={cn("size-5", isActive ? "text-primary" : "text-muted-foreground")} aria-hidden />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
