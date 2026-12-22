"use client";

import { Loader, LogOut, Palette } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DottedSeparator } from "@/components/dotted-separator";
import { useAppTheme } from "@/components/themes/theme-context";

import { useLogout } from "../api/use-logout";
import { useCurrent } from "../api/use-current";

export const UserButton = () => {
  const { mutate: logout } = useLogout();
  const { data: user, isLoading } = useCurrent();
  const { setPickerOpen, theme: appTheme } = useAppTheme();

  if (isLoading) {
    return (
      <div className="size-10 rounded-full flex items-center justify-center bg-muted border">
        <Loader className="size-4 animate-spin text-muted-foreground" aria-label="Loading account" />
      </div>
    );
  }

  if (!user) {
    return null;
  }

  const { name, email } = user;

  const avatarFallback = name
    ? name.charAt(0).toUpperCase()
    : email.charAt(0).toUpperCase() ?? "U";

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        className="relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        aria-label="Account menu"
      >
        <Avatar className="size-10 hover:opacity-75 transition border">
          <AvatarFallback className="bg-muted font-medium text-muted-foreground flex items-center justify-center">
            {avatarFallback}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="bottom" className="w-60" sideOffset={10}>
        <div className="flex flex-col items-center justify-center gap-2 px-2.5 py-4">
          <Avatar className="size-[52px] border">
            <AvatarFallback className="bg-muted text-xl font-medium text-muted-foreground flex items-center justify-center">
              {avatarFallback}
            </AvatarFallback>
          </Avatar>
          {/* Long names and emails shorten with "…"; the full value shows on hover. */}
          <div className="flex w-full min-w-0 flex-col items-center justify-center text-center">
            <p className="w-full truncate text-sm font-medium text-foreground" title={name || "User"}>
              {name || "User"}
            </p>
            <p className="w-full truncate text-xs text-muted-foreground" title={email}>{email}</p>
          </div>
        </div>
        <DottedSeparator className="mb-1" />
        {/* The one theme control: Light / Dark / System live in the picker, under Original. */}
        <DropdownMenuItem onSelect={() => setPickerOpen(true)} className="cursor-pointer">
          <Palette className="size-4 mr-2" aria-hidden />
          Themes
          {appTheme !== "original" && <span className="sr-only"> (an artistic theme is active)</span>}
        </DropdownMenuItem>
        <DottedSeparator className="my-1" />
        <DropdownMenuItem
          onClick={() => logout()}
          className="h-10 flex items-center justify-center text-destructive focus:text-destructive font-medium cursor-pointer"
        >
          <LogOut className="size-4 mr-2" aria-hidden />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
