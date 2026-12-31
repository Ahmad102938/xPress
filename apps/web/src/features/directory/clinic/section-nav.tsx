"use client";

import { useEffect, useState } from "react";
import { cn } from "@acurexpress/ui";

/**
 * The page's section links. Plain in-page links that work without scripts; the section being read is marked with
 * aria-current. Sticky from md only (unless `plain`): phones already have the header and the bottom menu.
 */
export function SectionNav({
  label,
  sections,
  plain = false,
}: {
  label: string;
  sections: { id: string; label: string }[];
  /** DP2: underlined links on the page itself, sticky on phones too (the doctor page has no bottom menu there). */
  plain?: boolean;
}) {
  const [current, setCurrent] = useState(sections[0]?.id);
  const ids = sections.map((s) => s.id).join(" ");
  useEffect(() => {
    // The last section whose top has passed the upper part of the screen; at the page's end, the last one.
    const update = () => {
      const order = ids.split(" ");
      const root = document.documentElement;
      const line = window.innerHeight * 0.4;
      const passed = order.filter(
        (id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= line,
      );
      const atEnd =
        window.scrollY > 0 && window.scrollY + window.innerHeight >= root.scrollHeight - 4;
      setCurrent(atEnd ? order.at(-1) : (passed.at(-1) ?? order[0]));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [ids]);
  if (sections.length < 2) return null;
  return (
    <nav
      aria-label={label}
      className={cn(
        "bg-panel md:sticky md:top-(--header-h) md:z-20",
        plain
          ? "border-b border-line motion-safe:transition-[top] motion-safe:duration-200 max-md:sticky max-md:top-(--header-h) max-md:z-20 max-md:-mx-4"
          : "rounded-card border border-line shadow-card",
      )}
    >
      <ul className={cn("scroller", plain ? "gap-6 px-4 md:px-0" : "px-2 md:px-3")}>
        {sections.map((s) => (
          <li key={s.id} className={cn("shrink-0", !plain && "max-md:flex-auto")}>
            <a
              href={`#${s.id}`}
              aria-current={current === s.id ? "location" : undefined}
              className={cn(
                "flex min-h-11 min-w-11 items-center justify-center border-b-2 text-sm focus-visible:-outline-offset-2 md:min-h-12 md:text-[15px]",
                !plain && "px-3 md:px-3.5",
                current === s.id
                  ? "border-brand-blue font-semibold text-brand-blue"
                  : "border-transparent font-medium text-body hover:text-brand-blue",
              )}
            >
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
