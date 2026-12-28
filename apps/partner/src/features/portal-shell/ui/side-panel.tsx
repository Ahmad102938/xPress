"use client";

import { useTranslations } from "next-intl";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@acurexpress/ui";
import { useReturnFocus } from "./return-focus";

/**
 * Detail panel: a right-hand drawer from 768px, a full-screen sheet on phones. Radix dialog: focus
 * trap, Escape, focus returns to the row's View button.
 */
export function SidePanel({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const t = useTranslations("portal.shell");
  const focus = useReturnFocus();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        closeLabel={t("close")}
        className="h-dvh rounded-none text-sm md:w-[440px]"
        {...focus}
      >
        <div className="border-b border-line px-4 pt-3.5 pr-14 pb-3 md:px-5 md:pt-5 md:pb-4">
          <SheetTitle className="flex flex-wrap items-center gap-2">{title}</SheetTitle>
          {description && <SheetDescription className="mt-1">{description}</SheetDescription>}
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4 md:px-5">{children}</div>
        {footer && <div className="border-t border-line bg-panel px-4 py-4 md:px-5">{footer}</div>}
      </SheetContent>
    </Sheet>
  );
}

/** Small label/value row used inside panels. */
export function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-2">
      <dt className="text-xs font-bold tracking-wide text-body uppercase">{label}</dt>
      <dd className="mt-1 text-sm text-ink">{children}</dd>
    </div>
  );
}
