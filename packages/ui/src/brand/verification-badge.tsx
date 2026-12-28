import { ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import type { BadgeType } from "@acurexpress/core";
import { cn } from "../lib/utils";

/*
 * Public doctor badges (Addendum B, §25 "Status labels").
 * The two levels must never look alike:
 *  - Verified: blue shield-check icon, navy text, white pill.
 *  - Registered: plain grey outline, no icon.
 * Which badge a doctor gets is decided on the server/database, never in UI code.
 */

/**
 * `compact`: beside a name on a phone the badge shows one word ("Verified", "Registered"). Its icon, colours and outline
 * are unchanged, and screen readers always get the full public wording.
 */
function Words({ full, short }: { full: string; short: string }) {
  return (
    <>
      <span aria-hidden="true" className="md:hidden">
        {short}
      </span>
      <span className="max-md:sr-only">{full}</span>
    </>
  );
}

export function VerifiedBadge({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const t = useTranslations("badges");
  return (
    <span
      title={t("verifiedHint")}
      className={cn(
        "inline-flex w-fit items-center gap-1 rounded-full border border-tint-blue bg-panel px-2 py-0.5 text-[13px] leading-5 font-semibold text-deep-blue",
        className,
      )}
    >
      <ShieldCheck aria-hidden="true" className="size-4 text-brand-blue" strokeWidth={2.25} />
      {compact ? <Words full={t("verified")} short={t("verifiedShort")} /> : t("verified")}
    </span>
  );
}

export function RegisteredBadge({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const t = useTranslations("badges");
  return (
    <span
      title={t("registeredHint")}
      className={cn(
        "inline-flex w-fit items-center rounded-full border border-[#94a3b8] bg-panel px-2 py-0.5 text-[13px] leading-5 font-medium text-body",
        className,
      )}
    >
      {compact ? <Words full={t("registered")} short={t("registeredShort")} /> : t("registered")}
    </span>
  );
}

/**
 * The Registered badge for an approved shop, clinic or independent doctor on the partner dashboard
 * (docs/specs/partner-t5-screens.md §9, R04): the same plain grey outline as Registered and never
 * the Verified shield. Its wording comes from the partner app ("Registered partner"), so no partner
 * wording ships in the shared strings the patient site merges.
 */
export function RegisteredPartnerBadge({
  label,
  hint,
  className,
}: {
  label: string;
  hint: string;
  className?: string;
}) {
  return (
    <span
      title={hint}
      className={cn(
        "inline-flex w-fit items-center rounded-full border border-[#94a3b8] bg-panel px-2 py-0.5 text-[13px] leading-5 font-medium text-body",
        className,
      )}
    >
      {label}
    </span>
  );
}

export function DoctorBadge({ type, className }: { type: BadgeType; className?: string }) {
  return type === "verified" ? (
    <VerifiedBadge className={className} />
  ) : (
    <RegisteredBadge className={className} />
  );
}
