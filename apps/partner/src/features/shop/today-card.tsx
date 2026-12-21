"use client";

import { useId, useState } from "react";
import { CalendarClock } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { Link, useRouter } from "@/i18n/navigation";
import { useNotConnected } from "@/features/portal-shell/not-connected";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { Switch } from "@/features/portal-shell/ui/fields";
import { StatusBadge } from "@/features/portal-shell/ui/status-badge";
import { time12 } from "@/features/portal-shell/ui/time";
import { setTodayClosure } from "./actions";

/**
 * Today card: open or closed, today's hours, and the "Temporarily closed today" switch. Seed 1:
 * notConnected(). P1 real shops (`real`): the switch confirms in the existing dialog, then sets or ends
 * today's closure (docs/specs/shop-partner-p1.md §14.3).
 */
export function ShopTodayCard({
  open,
  from,
  to,
  temporarilyClosed,
  dateLabel,
  hoursHref,
  real,
}: {
  open: boolean;
  from: string | null;
  to: string | null;
  temporarilyClosed: boolean;
  dateLabel: string;
  hoursHref: string;
  real?: { shopId: string; today: string };
}) {
  const t = useTranslations("portal.shop.dashboard");
  const tErr = useTranslations("portal.shop.errors");
  const notConnected = useNotConnected();
  const router = useRouter();
  const { toast } = useFeedback();
  const [closed, setClosed] = useState(temporarilyClosed);
  const id = useId();
  const isOpen = open && !closed;
  const confirmClosure = async (): Promise<boolean> => {
    if (!real) return true;
    const next = !closed;
    const result = await setTodayClosure({ shopId: real.shopId, on: next, date: real.today });
    if (!result.ok) {
      const key = tErr.has(result.error as never) ? result.error : "unavailable";
      toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
      return false;
    }
    setClosed(next);
    toast({ variant: "success", title: next ? t("closedToday") : t("reopened") });
    router.refresh();
    return true;
  };
  return (
    <Card
      title={t("today")}
      icon={CalendarClock}
      action={<span className="text-sm text-body">{dateLabel}</span>}
      className="h-full"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-tint-blue-soft p-4 ring-1 ring-line">
        <div>
          <StatusBadge
            tone={isOpen ? "success" : "neutral"}
            label={isOpen ? t("openNow") : t("closedNow")}
            size="md"
          />
          {isOpen && from && to && (
            <p className="mt-2 text-base font-semibold whitespace-nowrap text-ink tabular-nums">
              {t("todayHours", { from: time12(from), to: time12(to) })}
            </p>
          )}
        </div>
        <Link href={hoursHref} className={buttonClass.secondary}>
          {t("changeHours")}
        </Link>
      </div>
      <div className="mt-4 flex items-start justify-between gap-3 border-t border-line pt-4">
        <div>
          <p id={`${id}-l`} className="font-semibold text-ink">
            {t("tempClosed")}
          </p>
          <p className="mt-0.5 text-sm text-body">
            {real ? t("tempClosedHintReal") : t("tempClosedHint")}
          </p>
        </div>
        {real ? (
          <ConfirmDialog
            trigger={<Switch checked={closed} labelledBy={`${id}-l`} onChange={() => {}} />}
            title={closed ? t("reopenTodayTitle") : t("closeTodayTitle")}
            description={closed ? t("reopenTodayBody") : t("closeTodayBody")}
            confirmLabel={closed ? t("reopenToday") : t("closeToday")}
            destructive={false}
            onConfirm={confirmClosure}
          />
        ) : (
          <Switch
            checked={closed}
            labelledBy={`${id}-l`}
            onChange={(v) => {
              setClosed(v);
              notConnected();
            }}
          />
        )}
      </div>
    </Card>
  );
}
