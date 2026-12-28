"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@acurexpress/ui";

/**
 * A home card with an always-visible summary and a details area the patient can expand. Starts
 * collapsed so the card stays one compact row. The toggle is a real button with aria-expanded and
 * aria-controls; the details are removed from the tab order while hidden. No height animation
 * (reduced motion safe, no layout tricks).
 */
export function CollapsibleCard({
  summary,
  details,
  expandLabel,
  collapseLabel,
  labelledBy,
  className,
  header,
  actions,
}: {
  /** Optional line above the summary row (e.g. a label pill); the toggle then centres on the summary row. */
  header?: ReactNode;
  summary: ReactNode;
  /** Optional buttons: a full-width row under the summary on phones, beside the toggle from md. */
  actions?: ReactNode;
  details: ReactNode;
  expandLabel: string;
  collapseLabel: string;
  /** Id of the card heading, so the section is named by it. */
  labelledBy: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  return (
    <section aria-labelledby={labelledBy} className={className}>
      {header ? <div className="mb-3">{header}</div> : null}
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-3 md:gap-y-4",
          actions && "md:grid-cols-[minmax(0,1fr)_auto_auto]",
          header || actions ? "items-start md:items-center" : "items-start",
        )}
      >
        <div className="min-w-0">{summary}</div>
        {actions ? (
          <div className="col-span-2 row-start-2 md:col-span-1 md:col-start-2 md:row-start-1">
            {actions}
          </div>
        ) : null}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen((value) => !value)}
          className={cn(
            "col-start-2 row-start-1 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line text-ink hover:bg-tint-blue",
            actions && "md:col-start-3",
          )}
        >
          <ChevronDown
            aria-hidden="true"
            className={cn("size-5 transition-transform", open && "rotate-180")}
          />
          <span className="sr-only">{open ? collapseLabel : expandLabel}</span>
        </button>
      </div>
      <div id={detailsId} hidden={!open} className="mt-3 border-t border-line pt-3 md:mt-4 md:pt-4">
        {details}
      </div>
    </section>
  );
}
