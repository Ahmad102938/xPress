"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@acurexpress/ui";

/**
 * S-UI1b/S-UI1c (docs/specs/shop-logo-everywhere.md §3.3): a logo from the same-origin logo route, or a
 * fallback (the shop's initial unless one is given) when there is no URL or the image fails. Decorative: the
 * name is always shown beside it.
 */
export function LogoImage({
  url,
  name,
  className,
  initialClassName,
  fallback,
}: {
  url: string | null;
  name: string;
  /** Classes for the image (size, rounding, object fit). */
  className?: string;
  /** Classes for the initial (text size). */
  initialClassName?: string;
  /** Shown instead of the initial when there is no image (for example a tile's two initials). */
  fallback?: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a 60 s signed link; next/image cannot optimise it
      <img
        src={url}
        alt=""
        className={cn("object-cover", className)}
        onError={() => setFailed(true)}
      />
    );
  }
  if (fallback !== undefined) return <>{fallback}</>;
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "?";
  return (
    <span aria-hidden="true" className={cn("font-bold text-brand-blue", initialClassName)}>
      {initial}
    </span>
  );
}
