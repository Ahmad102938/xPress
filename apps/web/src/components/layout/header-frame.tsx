"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@acurexpress/ui";

/** Small wobbles of a finger do not count as a change of direction. */
const STEP = 8;

/**
 * The sticky site header. On phones, where it takes a lot of the screen, it slides away while reading down the page and
 * comes back on the first scroll up. It always shows at the top of the page and while something in it has keyboard
 * focus (the search box). No `translate` is set while it shows, so it never becomes a containing block for its menus.
 */
export function HeaderFrame({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const update = () => {
      // iOS bounces past both ends: that is not a scroll.
      const end = document.documentElement.scrollHeight - window.innerHeight;
      const y = Math.min(Math.max(window.scrollY, 0), Math.max(end, 0));
      if (y <= (ref.current?.offsetHeight ?? 0)) {
        last = y;
        setAway(false);
      } else if (Math.abs(y - last) >= STEP) {
        setAway(y > last);
        last = y;
      }
    };
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  return (
    <header
      ref={ref}
      data-away={away || undefined}
      className={cn(
        "sticky top-0 z-30 border-b border-line bg-panel motion-safe:transition-[translate,opacity] motion-safe:duration-200",
        away &&
          "max-md:not-has-focus-visible:-translate-y-full max-md:not-has-focus-visible:opacity-0",
      )}
    >
      {children}
    </header>
  );
}
