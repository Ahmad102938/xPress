"use client";

import { useEffect, useState } from "react";
import { cn } from "@acurexpress/ui";

/**
 * The page's section links. Plain in-page links that work without scripts; the section being read is marked with
 * aria-current. Sticky from md only: phones already have the header and the bottom menu.
 */
export function SectionNav({
  label,
  sections,
}: {
  label: string;
  sections: { id: string; label: string }[];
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
      className="rounded-card border border-line bg-panel shadow-card md:sticky md:top-16 md:z-20"
    >
      <ul className="scroller px-2 md:px-3">
        {sections.map((s) => (
          <li key={s.id} className="shrink-0 max-md:flex-auto">
            <a
              href={`#${s.id}`}
              aria-current={current === s.id ? "location" : undefined}
              className={cn(
                "flex min-h-11 items-center justify-center border-b-2 px-3 text-sm focus-visible:-outline-offset-2 md:min-h-12 md:px-3.5 md:text-[15px]",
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
