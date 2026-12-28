"use client";

import { useId, useRef, useState, useTransition } from "react";
import { cn } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { markAppointmentNoticesRead } from "@/features/appointments/actions";

/**
 * D2 redesign: Today / Tomorrow on the schedule (ARIA tabs: arrow keys, Home, End). Both days are rendered on the
 * server; this only switches which one shows.
 */
export function ScheduleTabs({
  header,
  label,
  tabs,
  panels,
}: {
  header: React.ReactNode;
  label: string;
  tabs: [string, string];
  panels: [React.ReactNode, React.ReactNode];
}) {
  const [active, setActive] = useState(0);
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const go = (i: number) => {
    setActive(i);
    refs.current[i]?.focus();
  };
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-3 sm:px-5 sm:pt-5">
        {header}
        <div
          role="tablist"
          aria-label={label}
          className="inline-flex rounded-lg bg-page p-1 ring-1 ring-line"
          onKeyDown={(e) => {
            const last = tabs.length - 1;
            if (e.key === "ArrowRight") go(active === last ? 0 : active + 1);
            else if (e.key === "ArrowLeft") go(active === 0 ? last : active - 1);
            else if (e.key === "Home") go(0);
            else if (e.key === "End") go(last);
            else return;
            e.preventDefault();
          }}
        >
          {tabs.map((t, i) => (
            <button
              key={t}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${id}-tab-${i}`}
              aria-selected={active === i}
              aria-controls={`${id}-panel-${i}`}
              tabIndex={active === i ? 0 : -1}
              onClick={() => setActive(i)}
              className={cn(
                "min-h-9 rounded-md px-3.5 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none pointer-coarse:min-h-11",
                active === i ? "bg-panel text-ink shadow-sm" : "text-body hover:text-ink",
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      {panels.map((p, i) => (
        <div
          key={i}
          role="tabpanel"
          id={`${id}-panel-${i}`}
          aria-labelledby={`${id}-tab-${i}`}
          hidden={active !== i}
          className={cn(
            "focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none focus-visible:ring-inset",
            // Only the shown panel may grow (a display class would override `hidden`).
            active === i && "lg:flex lg:flex-1 lg:flex-col",
          )}
        >
          {p}
        </div>
      ))}
    </>
  );
}

/** D2 redesign: marks the listed unread notices read (at most 100, the database's limit), then refreshes. */
export function MarkAllRead({
  workspaceId,
  ids,
  label,
  failed,
}: {
  workspaceId: string;
  ids: string[];
  label: string;
  failed: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState(false);
  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        disabled={pending || ids.length === 0}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            setError(false);
            const r = await markAppointmentNoticesRead({ workspaceId, ids: ids.slice(0, 100) });
            if (r.ok) router.refresh();
            else setError(true);
          })
        }
        className="inline-flex min-h-11 items-center rounded-md px-1 text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none disabled:opacity-60"
      >
        {label}
      </button>
      <span role="status" className="text-xs text-error">
        {error ? failed : null}
      </span>
    </span>
  );
}
