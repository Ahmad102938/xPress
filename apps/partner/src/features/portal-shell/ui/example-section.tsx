"use client";

import { Eye } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { cn } from "@acurexpress/ui";

/**
 * S-UI1 (docs/specs/shop-ui-redesign.md §5): a feature not built yet, shown with example data. The pill
 * comes first and describes the box for screen readers, so no figure inside is read as the partner's own.
 */
export function ExamplePill({ id, className }: { id?: string; className?: string }) {
  const t = useTranslations("portal.ui");
  return (
    <span
      id={id}
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-warning-bg px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-warning ring-1 ring-amber/60",
        className,
      )}
    >
      <Eye aria-hidden="true" className="size-3.5" />
      {t("examplePill")}
    </span>
  );
}

export function ExampleSection({
  children,
  className,
  note = false,
}: {
  children: React.ReactNode;
  className?: string;
  /** Adds "This section fills in when the feature goes live." under the pill. */
  note?: boolean;
}) {
  const t = useTranslations("portal.ui");
  const id = useId();
  return (
    <div
      data-example="true"
      aria-describedby={id}
      className={cn("grid min-w-0 grid-rows-[auto_minmax(0,1fr)] gap-2", className)}
    >
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <ExamplePill id={id} />
        {note && <span className="text-xs text-body">{t("exampleNote")}</span>}
      </p>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
