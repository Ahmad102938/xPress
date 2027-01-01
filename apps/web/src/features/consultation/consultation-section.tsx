import { Video } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { buttonVariants, cn } from "@acurexpress/ui";
import type { ConsultationSummary } from "@acurexpress/api-contract";
import { getPathname } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

const closed = (c: ConsultationSummary) => c.status === "ended" || c.status === "cancelled";

/** Open ones first, the soonest at the top; then the closed ones, the latest at the top. */
export function orderConsultations(items: ConsultationSummary[]): ConsultationSummary[] {
  const open = items.filter((c) => !closed(c));
  return [
    ...open.sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    ...items.filter(closed).sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
  ];
}

/** VID1 (docs/specs/consult-video-livekit.md §8): online consultations on My appointments. Nothing booked: nothing shown. */
export async function ConsultationSection({
  items,
  locale,
}: {
  items: ConsultationSummary[] | null;
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: "consultation" });
  const format = await getFormatter({ locale });
  if (items?.length === 0) return null;
  return (
    <section aria-labelledby="online-consultations" className="grid gap-3">
      <h2 id="online-consultations" className="text-base font-bold text-ink md:text-xl">
        {t("sectionTitle")}
      </h2>
      {items === null ? (
        <p role="alert" className="panel border border-line p-4 text-sm text-body">
          {t("loadError")}
        </p>
      ) : (
        <ul className="grid gap-3">
          {orderConsultations(items).map((c) => (
            <li
              key={c.id}
              className="panel flex flex-wrap items-center gap-3 border border-line p-4"
            >
              <span
                aria-hidden="true"
                className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-tint-blue text-brand-blue"
              >
                <Video className="size-5" />
              </span>
              <div className="min-w-0 flex-1 basis-48 text-sm text-body">
                <p className="text-[15px] font-bold break-words text-ink">{c.doctor.name}</p>
                <p>
                  {format.dateTime(new Date(c.startsAt), {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "Asia/Kolkata",
                  })}
                  {" · "}
                  {t("forPatient", { name: c.patientName })}
                </p>
                {closed(c) && <p>{t(c.status === "cancelled" ? "cancelled" : "ended.short")}</p>}
              </div>
              {!closed(c) && (
                /* A full page load: the browser allows the camera only on pages that arrive with that permission. */
                <a
                  href={getPathname({ href: `/consultations/${c.id}`, locale })}
                  className={cn(
                    buttonVariants({ variant: c.blocked ? "outline" : "primary" }),
                    "min-h-11",
                  )}
                >
                  {t(c.blocked ? "view" : "join")}
                  <span className="sr-only"> {c.doctor.name}</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
