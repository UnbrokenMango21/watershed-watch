"use client";

import Link from "next/link";
import { preloadMapModules } from "@/components/dashboard/mapModules";

/** A link to the dashboard (opens in a new tab) that starts loading the map code on hover, focus or touch. */
export function DashboardLink({ children, ...props }: Omit<React.ComponentProps<typeof Link>, "href">) {
  return (
    <Link href="/dashboard" target="_blank" rel="noopener" onPointerEnter={preloadMapModules} onFocus={preloadMapModules} onTouchStart={preloadMapModules} {...props}>
      {children}
      <span className="ww-visually-hidden"> (opens in a new tab)</span>
    </Link>
  );
}
