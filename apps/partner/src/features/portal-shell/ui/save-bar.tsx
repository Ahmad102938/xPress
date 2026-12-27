"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { buttonClass } from "./card";

/**
 * Sticky save bar: appears only with unsaved changes. Sits above the mobile bottom nav. Save submits
 * the form (validation first, then notConnected()); Discard restores the loaded values.
 */
export function StickySaveBar({
  dirty,
  onDiscard,
  formId,
  pending = false,
  inlineActions,
}: {
  dirty: boolean;
  onDiscard: () => void;
  formId: string;
  /** P1: a save is running (the buttons wait; nothing else changes). */
  pending?: boolean;
  /**
   * UI-R1: the form's own Save and Discard. While they are on screen the bar stays hidden, so there is one Save
   * at a time. (Without IntersectionObserver the bar simply shows.)
   */
  inlineActions?: React.RefObject<HTMLElement | null>;
}) {
  const t = useTranslations("portal.ui");
  const [inlineVisible, setInlineVisible] = useState(false);
  useEffect(() => {
    const target = inlineActions?.current;
    if (!target || typeof IntersectionObserver === "undefined") return;
    // The bottom tab bar and this bar cover about the last 140px of the screen.
    const observer = new IntersectionObserver(
      ([entry]) => setInlineVisible(entry?.isIntersecting ?? false),
      { rootMargin: "0px 0px -140px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [inlineActions]);
  if (!dirty || inlineVisible) return null;
  return (
    <div className="sb-open:md:left-[248px] fixed inset-x-0 bottom-16 z-30 border-t border-line bg-panel/95 px-4 py-3 shadow-[0_-4px_16px_rgb(15_27_51/0.08)] backdrop-blur md:bottom-0 md:left-[72px] md:px-6 xl:px-8">
      <div className="flex max-w-[1280px] items-center gap-3">
        <p className="hidden min-w-0 flex-1 items-center gap-2 text-sm font-semibold text-ink sm:flex">
          <span aria-hidden="true" className="size-2.5 rounded-full bg-warning" />
          {t("unsaved")}
        </p>
        <button
          type="button"
          disabled={pending}
          onClick={onDiscard}
          className={`${buttonClass.secondary} flex-1 sm:flex-none`}
        >
          {t("discard")}
        </button>
        <button
          type="submit"
          form={formId}
          disabled={pending}
          aria-busy={pending || undefined}
          className={`${buttonClass.primary} flex-[2] sm:flex-none`}
        >
          <Check aria-hidden="true" className="size-4" />
          {t("save")}
        </button>
      </div>
    </div>
  );
}
