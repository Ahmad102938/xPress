"use client";

import { useId } from "react";
import { CircleCheck, Info, Store } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { Switch } from "@/features/portal-shell/ui/fields";
import { StatusBadge } from "@/features/portal-shell/ui/status-badge";
import { time12 } from "@/features/portal-shell/ui/time";
import { useTodayClosure } from "./use-today-closure";

/**
 * Status strip for an approved shop whose setup is finished (replaces the approved banner and the
 * Today card): approval and patient visibility on the left; today's status, hours, "Change hours" and
 * the "Temporarily closed today" switch on the right. One line from `sm` up when it fits (it wraps
 * instead of overflowing), two lines on a phone. Nothing folds, so nothing moves.
 */
export function ShopStatusStrip({
  listed,
  onMap,
  open,
  from,
  to,
  temporarilyClosed,
  hoursHref,
  real,
}: {
  listed: boolean | null;
  onMap: boolean;
  open: boolean;
  from: string | null;
  to: string | null;
  temporarilyClosed: boolean;
  hoursHref: string;
  real: { shopId: string; today: string };
}) {
  const t = useTranslations("portal.shop.dashboard");
  const tStrip = useTranslations("portal.shop.strip");
  const tDir = useTranslations("portal.shop.directory.short");
  const { closed, confirm } = useTodayClosure(temporarilyClosed, real);
  const id = useId();
  const isOpen = open && !closed;
  const visibility =
    listed === null
      ? null
      : listed
        ? onMap
          ? tDir("listedOnMap")
          : tDir("listed")
        : tDir("notListed");
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="panel flex flex-col gap-3 bg-panel px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-6 sm:px-5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden="true"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-tint-green text-green-ink"
        >
          <CircleCheck className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-sm font-semibold text-ink">
            {tStrip("title")}
          </h2>
          {visibility && (
            <p className="flex items-center gap-1.5 text-[13px] text-body">
              {listed ? (
                <Store aria-hidden="true" className="size-3.5 shrink-0 text-green-ink" />
              ) : (
                <Info aria-hidden="true" className="size-3.5 shrink-0" />
              )}
              {visibility}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 sm:border-t-0 sm:pt-0">
        <p className="flex items-center gap-2 text-sm">
          <span className="font-semibold text-ink">{t("today")}</span>
          <StatusBadge
            tone={isOpen ? "success" : "neutral"}
            label={isOpen ? t("openNow") : t("closedNow")}
          />
          {isOpen && from && to && (
            <span className="whitespace-nowrap text-ink tabular-nums">
              {t("todayHours", { from: time12(from), to: time12(to) })}
            </span>
          )}
        </p>
        <Link
          href={hoursHref}
          className="inline-flex min-h-11 items-center rounded-lg px-1 text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none pointer-fine:min-h-9"
        >
          {t("changeHours")}
        </Link>
        <div className="flex min-h-11 items-center gap-2 pointer-fine:min-h-9">
          <span id={`${id}-closed`} className="text-sm text-ink">
            {t("tempClosed")}
          </span>
          <ConfirmDialog
            trigger={<Switch checked={closed} labelledBy={`${id}-closed`} onChange={() => {}} />}
            title={closed ? t("reopenTodayTitle") : t("closeTodayTitle")}
            description={closed ? t("reopenTodayBody") : t("closeTodayBody")}
            confirmLabel={closed ? t("reopenToday") : t("closeToday")}
            destructive={false}
            onConfirm={confirm}
          />
        </div>
      </div>
    </section>
  );
}
