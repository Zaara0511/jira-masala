"use client";

import Link from "next/link";
import { forwardRef } from "react";

import { useAppTheme } from "@/components/themes/theme-context";

/**
 * A link that ends any theme preview before navigating, so the next page
 * (sign in, sign up) shows the visitor's saved theme.
 */
export const PreviewSafeLink = forwardRef<HTMLAnchorElement, React.ComponentProps<typeof Link>>(
  function PreviewSafeLink({ onClick, ...props }, ref) {
    const { clearPreview } = useAppTheme();
    return (
      <Link
        ref={ref}
        {...props}
        onClick={(e) => {
          clearPreview();
          onClick?.(e);
        }}
      />
    );
  },
);
