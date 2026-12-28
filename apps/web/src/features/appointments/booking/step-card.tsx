"use client";

import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { cardClass } from "@/features/directory/clinic/chips";

/** One of the numbered booking steps: open, done (its answer, with Edit) or still to come (its title). */
export function StepCard({
  n,
  title,
  state,
  answer,
  onEdit,
  children,
}: {
  n: number;
  title: string;
  state: "open" | "done" | "next";
  answer?: ReactNode;
  /** Absent when the answer cannot be changed (the person, when a visit is being moved). */
  onEdit?: (() => void) | undefined;
  children: ReactNode;
}) {
  const t = useTranslations("booking");
  return (
    <li
      aria-current={state === "open" ? "step" : undefined}
      className={cn(
        cardClass,
        "min-w-0 p-3.5 md:p-5",
        state === "next" && "shadow-none max-md:py-2.5",
      )}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold md:size-8",
            state === "open" && "bg-brand-blue text-white",
            state === "done" && "bg-tint-teal text-green-ink",
            state === "next" && "border border-line bg-page text-body",
          )}
        >
          {state === "done" ? <Check className="size-4" /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id={`booking-step-${n}`}
            tabIndex={-1}
            className={cn(
              "scroll-mt-36 outline-none",
              state === "done"
                ? "text-[13px] leading-[18px] text-body"
                : "text-base leading-6 font-bold md:text-lg",
              state === "open" && "text-ink",
              state === "next" && "text-body",
            )}
          >
            <span className="sr-only">{t("stepOf", { n, total: 3 })}: </span>
            {title}
          </h2>
          {state === "done" && <p className="font-semibold break-words text-ink">{answer}</p>}
        </div>
        {state === "done" && onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="min-h-11 shrink-0 cursor-pointer px-2 text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
          >
            {t("edit")}
            <span className="sr-only">: {title}</span>
          </button>
        )}
      </div>
      {state === "open" && <div className="mt-3 md:mt-4">{children}</div>}
    </li>
  );
}
