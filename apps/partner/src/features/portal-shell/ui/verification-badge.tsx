"use client";

import { Hourglass, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn, Popover, PopoverContent, PopoverTrigger } from "@acurexpress/ui";

/**
 * Verification badges (D8, CLAUDE.md hard rule): "A-CureXpress Verified" (blue shield) and the
 * Registered badges (plain grey outline, no icon) never look alike. Which one shows comes from data.
 * Only the verified badge opens a short "what was checked" note.
 */
export type VerificationLevel =
  "registered_partner" | "registered_doctor" | "verified" | "pending_review";

export function VerificationBadge({
  level,
  className,
}: {
  level: VerificationLevel;
  className?: string;
}) {
  const t = useTranslations("portal.verification");
  if (level === "verified") {
    return (
      <Popover>
        <PopoverTrigger
          className={cn(
            "inline-flex min-h-8 w-fit items-center gap-1 rounded-full border border-tint-blue bg-panel px-2 py-0.5 text-[13px] font-semibold text-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
            className,
          )}
        >
          <ShieldCheck aria-hidden="true" className="size-4 text-brand-blue" strokeWidth={2.25} />
          {t("verified")}
        </PopoverTrigger>
        <PopoverContent className="max-w-xs text-sm">
          <p className="font-semibold text-ink">{t("checkedTitle")}</p>
          <ul className="mt-1 list-disc pl-5 text-body">
            <li>{t("checked1")}</li>
            <li>{t("checked2")}</li>
            <li>{t("checked3")}</li>
          </ul>
        </PopoverContent>
      </Popover>
    );
  }
  if (level === "pending_review") {
    return (
      <span
        className={cn(
          "inline-flex w-fit items-center gap-1 rounded-full bg-warning-bg px-2 py-0.5 text-[13px] font-semibold text-warning",
          className,
        )}
      >
        <Hourglass aria-hidden="true" className="size-3.5" />
        {t("pending")}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-full border border-line-strong bg-panel px-2 py-0.5 text-[13px] font-medium text-body",
        className,
      )}
    >
      {level === "registered_doctor" ? t("registeredDoctor") : t("registeredPartner")}
    </span>
  );
}
