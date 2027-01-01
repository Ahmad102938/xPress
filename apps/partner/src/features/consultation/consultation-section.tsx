import { Video } from "lucide-react";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { buttonVariants, cn } from "@acurexpress/ui";
import type { ConsultationSummary } from "@acurexpress/api-contract";
import { getPathname } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";
import { loadWorkspaceConsultations } from "./data";

const closed = (c: ConsultationSummary) => c.status === "ended" || c.status === "cancelled";

/** VID1 (docs/specs/consult-video-livekit.md §8): a doctor's online consultations. None: nothing shown. */
export async function OnlineConsultations({ workspaceId }: { workspaceId: string }) {
  const [items, t, format, locale] = await Promise.all([
    loadWorkspaceConsultations(workspaceId),
    getTranslations("portal.consultation"),
    getFormatter(),
    getLocale(),
  ]);
  if (items?.length === 0) return null;
  const open = (items ?? [])
    .filter((c) => !closed(c))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const rows = [...open, ...(items ?? []).filter(closed)];
  return (
    <section aria-labelledby="online-consultations" className="panel mb-4 min-w-0 bg-panel">
      <h2
        id="online-consultations"
        className="px-4 pt-3 pb-2 text-base font-bold text-ink sm:px-5 md:pt-4"
      >
        {t("sectionTitle")}
      </h2>
      {items === null ? (
        <p role="alert" className="border-t border-line px-4 py-3 text-sm text-body sm:px-5">
          {t("loadError")}
        </p>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {rows.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
              <Video aria-hidden="true" className="size-5 shrink-0 text-brand-blue" />
              <div className="min-w-0 flex-1 basis-44 text-sm text-body">
                <p className="font-semibold break-words text-ink">{c.patientName}</p>
                <p>
                  {format.dateTime(new Date(c.startsAt), {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "Asia/Kolkata",
                  })}
                  {" · "}
                  {c.reference}
                </p>
                {closed(c) && (
                  <p>
                    {t(c.status === "cancelled" ? "cancelled" : `result.${c.result ?? "pending"}`)}
                  </p>
                )}
              </div>
              {!closed(c) && (
                /* A full page load: the browser allows the camera only on pages that arrive with that permission. */
                <a
                  href={getPathname({
                    href: workspaceHref(workspaceId, `doctor/consultations/online/${c.id}`),
                    locale,
                  })}
                  className={cn(
                    buttonVariants({ variant: c.blocked ? "outline" : "primary" }),
                    "min-h-11",
                  )}
                >
                  {t(c.blocked ? "view" : "open")}
                  <span className="sr-only"> {c.patientName}</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
