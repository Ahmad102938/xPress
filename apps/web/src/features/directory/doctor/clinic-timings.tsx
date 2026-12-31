"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";

/** The row of actions under a clinic; "See all timings" opens the tables below it. */
export function ClinicTimings({
  name,
  actions,
  children,
}: {
  name: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("directory.doctor");
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5">
        {actions}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-sm font-medium text-ink hover:text-brand-blue"
        >
          {open ? t("hideTimings") : t("seeTimings")}
          <span className="sr-only">: {name}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn("size-4 motion-safe:transition-transform", open && "rotate-180")}
          />
        </button>
      </div>
      <div id={id} hidden={!open} className="pt-1 pb-2">
        {children}
      </div>
    </>
  );
}
