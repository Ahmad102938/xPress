import { CalendarOff, Stethoscope } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import type { ScheduleVM } from "@/portal/data";
import * as f from "@/features/portal-shell/format";
import { Card } from "@/features/portal-shell/ui/card";
import { time12 } from "@/features/portal-shell/ui/time";
import { ConflictWarning } from "./conflict-warning";
import { ModeChip } from "./rows";

/** Read-only per-doctor weekly overview and leave at this clinic, plus the conflict warning. */
export async function DoctorScheduleOverview({ vm }: { vm: ScheduleVM }) {
  const [tp, format] = await Promise.all([getTranslations("portal"), getFormatter()]);
  const t = f.loose(tp);
  return (
    <Card
      title={t("clinic.schedule.doctorsTitle")}
      description={t("clinic.schedule.caption")}
      icon={Stethoscope}
    >
      {vm.conflicts.map((c, i) => (
        <ConflictWarning
          key={i}
          title={t("clinic.schedule.conflictTitle")}
          body={t("clinic.schedule.conflict", {
            doctor: c.doctorName,
            day: t(`hours.days.${c.day}`),
            from: time12(c.from),
            to: time12(c.to),
          })}
        />
      ))}
      <ul className="mt-3 grid gap-4 md:mt-4">
        {vm.doctors.map((d) => (
          <li
            key={d.doctorId}
            id={`doctor-${d.doctorId}`}
            className="scroll-mt-24 rounded-xl border border-line p-4"
          >
            <p className="font-bold text-ink">{d.doctorName}</p>
            {d.slots.length === 0 ? (
              <p className="mt-1 text-sm text-body">{t("clinic.schedule.noSlots")}</p>
            ) : (
              <table className="mt-2 w-full text-left text-sm">
                <caption className="sr-only">{d.doctorName}</caption>
                <thead>
                  <tr className="text-xs tracking-wide text-body uppercase">
                    <th scope="col" className="py-1 font-bold">
                      {t("clinic.schedule.day")}
                    </th>
                    <th scope="col" className="py-1 font-bold">
                      {t("hours.from")} – {t("hours.to")}
                    </th>
                    <th scope="col" className="py-1 font-bold">
                      {t("clinic.appointments.mode")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.slots.map((s, i) => (
                    <tr key={i} className="border-t border-line">
                      <th scope="row" className="py-2 font-medium text-ink">
                        {t(`hours.days.${s.day}`)}
                      </th>
                      <td className="py-2 text-ink tabular-nums">
                        {time12(s.from)} – {time12(s.to)}
                      </td>
                      <td className="py-2">
                        <ModeChip mode={s.mode} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="mt-2 flex items-center gap-1.5 text-sm text-body">
              <CalendarOff aria-hidden="true" className="size-4" />
              {d.leave.length
                ? d.leave
                    .map((l) =>
                      t("clinic.schedule.leave", {
                        from: f.date(format, l.from),
                        to: f.date(format, l.to),
                      }),
                    )
                    .join(" · ")
                : t("clinic.schedule.noLeave")}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
