import { Building2, CalendarDays, Video } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { AppointmentRow, RosterDoctor } from "@/portal/data";
import { Status } from "@/features/portal-shell/ui/status";
import { time12 } from "@/features/portal-shell/ui/time";
import { VerificationBadge } from "@/features/portal-shell/ui/verification-badge";

/** Mode chip: icon and text (Offline at clinic / Online). */
export function ModeChip({ mode, className }: { mode: "offline" | "online"; className?: string }) {
  const t = useTranslations("portal.modes");
  const Icon = mode === "online" ? Video : Building2;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        mode === "online" ? "bg-[#e6f7f7] text-[#0b5e5d]" : "bg-tint-blue text-deep-blue",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {mode === "online" ? t("onlineShort") : t("offlineShort")}
    </span>
  );
}

/** One appointment: time, booking id, doctor, mode and status. Never patient data (D5). */
export function AppointmentItem({ a, action }: { a: AppointmentRow; action?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 rounded-xl bg-tint-blue-soft p-3 ring-1 ring-line sm:flex">
      <span className="inline-flex min-w-16 flex-col items-center rounded-lg bg-panel px-2 py-1 text-center ring-1 ring-line">
        <span className="text-sm font-bold text-ink tabular-nums">
          {time12(a.time).replace(/ (AM|PM)$/, "")}
        </span>
        <span className="text-xs font-semibold text-body">{time12(a.time).slice(-2)}</span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-deep-blue tabular-nums">{a.id}</span>
          <ModeChip mode={a.mode} />
        </p>
        <p className="mt-0.5 font-medium break-words text-ink">{a.doctorName}</p>
      </div>
      <div className="col-start-2 flex flex-wrap items-center gap-2 sm:shrink-0">
        <Status kind="booking" value={a.status} />
        {action}
      </div>
    </div>
  );
}

export function RosterItem({ d, action }: { d: RosterDoctor; action?: React.ReactNode }) {
  const t = useTranslations("portal");
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-xl bg-tint-blue-soft p-3 ring-1 ring-line">
      <span
        aria-hidden="true"
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-deep-blue font-bold text-white"
      >
        {d.initials}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">{d.name}</span>
          <span className="text-sm text-body">
            {d.qualifications} · {d.speciality}
          </span>
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <VerificationBadge
            level={
              d.verification === "verified"
                ? "verified"
                : d.verification === "registered"
                  ? "registered_doctor"
                  : "pending_review"
            }
          />
          <Status kind="link" value={d.link} />
        </div>
        <p className="mt-1.5 text-sm text-body">
          {t("clinic.doctors.languages", { list: d.languages.join(", ") })} ·{" "}
          {t("clinic.doctors.experience", { count: d.experienceYears })}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-body">
          <CalendarDays aria-hidden="true" className="size-4" />
          {d.modes.length
            ? t("clinic.doctors.bookable", {
                modes: d.modes.map((m) => t(`modes.${m}`)).join(", "),
              })
            : t("clinic.doctors.notBookable")}
        </p>
      </div>
      {action}
    </div>
  );
}
