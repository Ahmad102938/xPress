import { ArrowRight, EyeOff, Headset, PauseCircle, Radio } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import type { ListingState } from "@/portal/data";
import { Status } from "./status";

/** Listing banner (brief §10): not visible yet / live / paused with "Contact partner support". */
export function ListingBanner({
  state,
  stepsDone,
  stepsTotal,
  continueHref,
  helpHref,
}: {
  state: ListingState;
  stepsDone: number;
  stepsTotal: number;
  continueHref: string;
  helpHref: string;
}) {
  const t = useTranslations("portal.listingBanner");
  const Icon = state === "live" ? Radio : state === "paused" ? PauseCircle : EyeOff;
  return (
    <section
      aria-labelledby="listing-title"
      className={cn(
        "flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center",
        state === "live"
          ? "border-[#bbe5c8] bg-tint-green"
          : state === "paused"
            ? "border-[#f5c2c2] bg-[#fdf2f2]"
            : "border-[#f3d8a0] bg-warning-bg",
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
        <span
          aria-hidden="true"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-panel/70 text-ink"
        >
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 id="listing-title" className="text-sm font-semibold text-ink">
              {t(`${state}.title`)}
            </h2>
            <Status kind="listing" value={state} />
            {state === "not_visible" && (
              <span className="text-xs text-body">
                {t("steps", { done: stepsDone, total: stepsTotal })}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[13px] text-ink/80">{t(`${state}.body`)}</p>
        </div>
      </div>
      {state === "not_visible" && (
        <Link
          href={continueHref}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-brand-blue px-4 text-sm font-semibold text-white hover:bg-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none pointer-fine:min-h-10"
        >
          {t("continue")}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      )}
      {state === "paused" && (
        <Link
          href={helpHref}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-panel px-4 text-sm font-semibold text-[#a1121a] ring-1 ring-[#f5c2c2] hover:bg-[#fdecec] focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none pointer-fine:min-h-10"
        >
          <Headset aria-hidden="true" className="size-4" />
          {t("contactSupport")}
        </Link>
      )}
    </section>
  );
}
