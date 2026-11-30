import { Clock, UserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import type { ApplicationDetail } from "../schema";
import { ReviewStatusLabel } from "./review-status";

export async function ApplicationHeader({
  detail,
  typeLabel,
}: {
  detail: ApplicationDetail;
  typeLabel: string;
}) {
  const t = await getTranslations("review.detail");
  const a = detail.application;
  return (
    <div className={cn(card, "p-5 sm:p-6")}>
      <p className="text-xs font-semibold tracking-wide text-body uppercase">{typeLabel}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
          {a.business_name ?? "—"}
        </h1>
        <ReviewStatusLabel status={a.status} className="text-sm" />
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-body">
        <li>{t("round", { round: a.review_round })}</li>
        {a.submitted_at && (
          <li className="inline-flex items-center gap-1.5">
            <Clock aria-hidden="true" className="size-4" />
            {t("waitingSince", { date: formatDateTime(a.submitted_at) })}
          </li>
        )}
        {detail.picked_up_by_name && (
          <li className="inline-flex items-center gap-1.5">
            <UserRound aria-hidden="true" className="size-4" />
            {t("pickedUpBy", { name: detail.picked_up_by_name })}
          </li>
        )}
        <li className="font-mono text-xs leading-5">{t("shortId", { id: a.id.slice(0, 8) })}</li>
      </ul>
    </div>
  );
}
