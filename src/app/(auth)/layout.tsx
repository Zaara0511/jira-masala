"use client";

import { Logo } from "@/components/logo";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Button } from "@/components/ui/button";
import { ThemeArt } from "@/components/themes/theme-art";

interface AuthLayoutProps {
  children: React.ReactNode;
};

const AuthLayout = ({ children }: AuthLayoutProps) => {
  const pathname = usePathname();
  const isSignIn = pathname === "/sign-in";

  return ( 
    // data-auth-shell: styling hook for the artistic themes.
    <main data-auth-shell className="bg-muted min-h-screen">
      <div className="mx-auto max-w-screen-2xl p-4">
        <nav className="flex justify-between items-center">
          {/* BUG-32: reserve the logo's box and load it eagerly (no layout shift). */}
          <div className="relative h-14 w-[152px] shrink-0">
            <Logo className="h-14" />
          </div>
          <Button asChild variant="secondary">
            <Link href={isSignIn ? "/sign-up" : "/sign-in"}>
              {isSignIn ? "Sign Up" : "Login"}
            </Link>
          </Button>
        </nav>
        <div className="flex flex-col items-center justify-center pt-4 md:pt-14">
          {children}
        </div>
        <ThemeArt slot="login" className="pointer-events-none absolute right-[6%] top-32 hidden size-24 md:block" />
      </div>
    </main>
   );
}
 
export default AuthLayout;