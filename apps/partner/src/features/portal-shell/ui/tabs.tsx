"use client";

import { useRef } from "react";
import { cn } from "@acurexpress/ui";

/**
 * Tabs (WAI-ARIA tabs pattern: arrow keys move between tabs; the panel is labelled by its tab).
 * Controlled by the caller.
 */
export function Tabs<V extends string>({
  label,
  value,
  onChange,
  tabs,
  idBase,
}: {
  label: string;
  value: V;
  onChange: (v: V) => void;
  tabs: { value: V; label: string; count?: number; disabled?: boolean }[];
  idBase: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = tabs.filter((t) => !t.disabled);
  const move = (dir: 1 | -1) => {
    const i = enabled.findIndex((t) => t.value === value);
    const next = enabled[(i + dir + enabled.length) % enabled.length]!;
    onChange(next.value);
    refs.current[tabs.indexOf(next)]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {tabs.map((tab, i) => {
        const selected = tab.value === value;
        return (
          <button
            key={tab.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${idBase}-tab-${tab.value}`}
            aria-selected={selected}
            aria-controls={`${idBase}-panel`}
            tabIndex={selected ? 0 : -1}
            disabled={tab.disabled}
            onClick={() => onChange(tab.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") move(1);
              if (e.key === "ArrowLeft") move(-1);
            }}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold whitespace-nowrap focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none disabled:opacity-50",
              selected
                ? "bg-deep-blue text-white"
                : "bg-tint-blue-soft text-ink ring-1 ring-line hover:bg-tint-blue",
            )}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span
                className={cn(
                  "rounded-full px-1.5 text-xs tabular-nums",
                  selected ? "bg-white/20" : "bg-panel text-body",
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({
  idBase,
  value,
  children,
}: {
  idBase: string;
  value: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="tabpanel"
      id={`${idBase}-panel`}
      aria-labelledby={`${idBase}-tab-${value}`}
      tabIndex={0}
      className="mt-3 focus-visible:outline-none md:mt-4"
    >
      {children}
    </div>
  );
}
