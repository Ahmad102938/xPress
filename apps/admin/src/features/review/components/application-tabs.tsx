"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@acurexpress/ui";

export type ApplicationTab = {
  id: string;
  label: string;
  badge?: string | number;
  content: ReactNode;
};

/**
 * Tabs for the application page main column (WAI-ARIA tabs pattern): one panel at a time, arrow
 * keys / Home / End move between tabs, every panel stays in the DOM (hidden), so server-rendered
 * content is not refetched when switching.
 */
export function ApplicationTabs({ tabs, label }: { tabs: ApplicationTab[]; label: string }) {
  const uid = useId();
  const [active, setActive] = useState(tabs[0]?.id ?? "");
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  const focusTab = (index: number) => {
    const tab = tabs[(index + tabs.length) % tabs.length];
    if (!tab) return;
    setActive(tab.id);
    refs.current[tab.id]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowRight") focusTab(index + 1);
    else if (event.key === "ArrowLeft") focusTab(index - 1);
    else if (event.key === "Home") focusTab(0);
    else if (event.key === "End") focusTab(tabs.length - 1);
    else return;
    event.preventDefault();
  };

  return (
    <div>
      <div>
        <div
          role="tablist"
          aria-label={label}
          className="grid grid-cols-2 gap-1 rounded-2xl border border-line bg-panel p-1.5 shadow-[var(--shadow-panel)] sm:flex lg:grid xl:flex"
        >
          {tabs.map((tab, index) => {
            const selected = tab.id === active;
            return (
              <button
                key={tab.id}
                ref={(node) => {
                  refs.current[tab.id] = node;
                }}
                id={`${uid}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${uid}-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActive(tab.id)}
                onKeyDown={(event) => onKeyDown(event, index)}
                className={cn(
                  "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold whitespace-nowrap text-body hover:bg-tint-blue-soft hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                  selected && "bg-deep-blue text-white hover:bg-deep-blue hover:text-white",
                )}
              >
                {tab.label}
                {tab.badge !== undefined && (
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs tabular-nums",
                      selected ? "bg-white/20 text-white" : "bg-page text-body",
                    )}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          id={`${uid}-panel-${tab.id}`}
          role="tabpanel"
          aria-labelledby={`${uid}-tab-${tab.id}`}
          hidden={tab.id !== active}
          tabIndex={0}
          className="mt-3.5 focus-visible:outline-none md:mt-5"
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
