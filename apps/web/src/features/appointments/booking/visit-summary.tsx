"use client";

import type { ReactNode } from "react";
import { CalendarDays, IndianRupee, MapPin, type LucideIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn, RegisteredBadge, VerifiedBadge } from "@acurexpress/ui";
import { cardClass } from "@/features/directory/clinic/chips";
import { ProfileLink } from "@/features/directory/components/profile-link";
import { DoctorAvatar } from "@/features/directory/clinic/doctor-avatar";
import { useVisitWords } from "./slot-picker";

export interface VisitDoctor {
  reference: string;
  name: string;
  verified: boolean;
  /** Speciality and qualification, whatever is listed. */
  line: string | null;
}
export interface VisitClinic {
  reference: string;
  name: string;
  address: string;
}

/** "Mon 28 Dec, 10:00 AM" in IST. */
export function useVisitTime(): (iso: string) => string {
  return useVisitWords().full;
}
export function useRupees(): (paise: number) => string {
  const format = useFormatter();
  return (paise) =>
    format.number(paise / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
}

export interface VisitRow {
  Icon: LucideIcon;
  label: string;
  value: ReactNode;
  note?: string;
}

/** Label and value rows with an icon, shared by the summary and the review step. */
export function VisitRows({ rows, className }: { rows: VisitRow[]; className?: string }) {
  return (
    <dl className={cn("grid gap-2.5 md:gap-3.5", className)}>
      {rows.map(({ Icon, label, value, note }) => (
        <div key={label} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3">
          <dt className="col-start-2 text-[13px] leading-[18px] text-body">{label}</dt>
          <dd className="col-start-2 text-[15px] font-semibold break-words text-ink tabular-nums md:text-base">
            {value}
            {note && (
              <span className="block text-[13px] leading-[18px] font-normal text-body">{note}</span>
            )}
          </dd>
          <Icon
            aria-hidden="true"
            className="col-start-1 row-span-2 row-start-1 mt-1 size-5 text-brand-blue"
          />
        </div>
      ))}
    </dl>
  );
}

/** "Your visit": the live choice beside the steps. `action` holds the one primary button, when it belongs here. */
export function VisitSummary({
  doctor,
  clinic,
  startsAt,
  feePaise,
  price,
  action,
  className,
}: {
  doctor: VisitDoctor;
  clinic: VisitClinic;
  startsAt: string | null;
  feePaise: number;
  /** OF1: the price lines of a visit with an offer, in place of the fee. */
  price?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const t = useTranslations("booking");
  const when = useVisitTime();
  const rupees = useRupees();
  const rows: VisitRow[] = [
    {
      Icon: MapPin,
      label: t("clinic"),
      value: (
        <ProfileLink type="clinic" reference={clinic.reference}>
          {clinic.name}
        </ProfileLink>
      ),
      note: clinic.address,
    },
    {
      Icon: CalendarDays,
      label: t("time"),
      value: startsAt ? t("whenIst", { when: when(startsAt) }) : t("notChosen"),
    },
    ...(price
      ? []
      : [{ Icon: IndianRupee, label: t("fee"), value: rupees(feePaise), note: t("payNote") }]),
  ];
  return (
    <section aria-labelledby="visit-summary" className={cn(cardClass, "p-3.5 md:p-5", className)}>
      <h2 id="visit-summary" className="text-base leading-6 font-semibold">
        {t("review")}
      </h2>
      <div className="mt-2.5 flex items-start gap-3 border-b border-line pb-3 md:mt-4 md:pb-4">
        <DoctorAvatar name={doctor.name} className="size-12" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="font-semibold break-words text-ink">
              <ProfileLink type="doctor" reference={doctor.reference}>
                {doctor.name}
              </ProfileLink>
            </p>
            {doctor.verified ? <VerifiedBadge compact /> : <RegisteredBadge compact />}
          </div>
          {doctor.line && (
            <p className="mt-0.5 text-sm text-body md:mt-1 md:text-[15px]">{doctor.line}</p>
          )}
        </div>
      </div>
      <VisitRows rows={rows} className="mt-3 md:mt-4" />
      {price && <div className="mt-3 border-t border-line pt-3">{price}</div>}
      {action && <div className="mt-5">{action}</div>}
    </section>
  );
}
