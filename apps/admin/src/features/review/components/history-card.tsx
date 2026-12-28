import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import type { ApplicationDetail } from "../schema";
import { ReviewStatusLabel } from "./review-status";

/** Decisions (oldest first) and the latest round's requested changes. */
export async function HistoryCard({ detail }: { detail: ApplicationDetail }) {
  const t = await getTranslations("review");
  const actor = (d: ApplicationDetail["decisions"][number]) =>
    d.actor_kind === "staff" && d.actor_name
      ? t("history.staff", { name: d.actor_name })
      : d.actor_kind === "applicant"
        ? t("history.applicant")
        : t("history.unknown");
  const docLabel = (docType: string | null) =>
    docType && t.has(`docTypes.${docType}` as never)
      ? t(`docTypes.${docType}` as never)
      : (docType ?? "—");
  const round = detail.review_items[0]?.review_round;
  return (
    <section aria-labelledby="history-title" className={cn(card, "p-4 sm:p-6")}>
      <h2 id="history-title" className="text-lg font-bold">
        {t("history.title")}
      </h2>
      {detail.decisions.length === 0 ? (
        <p className="mt-3 text-sm text-body">{t("history.empty")}</p>
      ) : (
        <ol className="mt-3 space-y-3 border-l-2 border-line pl-4 md:mt-4 md:space-y-4">
          {detail.decisions.map((d, index) => (
            <li key={`${d.created_at}-${index}`}>
              <div className="flex flex-wrap items-center gap-2">
                <ReviewStatusLabel status={d.to_status} />
                <span className="text-sm text-body">{formatDateTime(d.created_at)}</span>
              </div>
              <p className="mt-1 text-sm text-ink">
                {d.withdrawn ? t("history.withdrawn") : actor(d)}
              </p>
              {d.reason && (
                <p className="mt-1 text-sm whitespace-pre-line text-body">“{d.reason}”</p>
              )}
            </li>
          ))}
        </ol>
      )}
      <h3 className="mt-4 text-sm font-bold text-ink md:mt-6">
        {round ? t("history.items", { round }) : t("history.noItems")}
      </h3>
      {detail.review_items.length > 0 && (
        <ul className="mt-2 space-y-2">
          {detail.review_items.map((item, index) => (
            <li
              key={`${item.target_key}-${index}`}
              className="rounded-lg bg-tint-blue-soft p-3 text-sm"
            >
              <p className="font-semibold text-ink">
                {item.target_type === "section"
                  ? t.has(`decision.sectionLabels.${item.target_key}` as never)
                    ? t(`decision.sectionLabels.${item.target_key}` as never)
                    : item.target_key
                  : docLabel(item.doc_type)}
              </p>
              <p className="mt-0.5 text-body">{item.partner_note}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
