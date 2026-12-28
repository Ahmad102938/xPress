"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import type { CardDoctor } from "./card";
import { ClinicDoctorCard } from "./doctor-card";
import type { Weekday } from "./time";

/** Cards shown before "Show all"; speciality filters appear above FILTER_FROM doctors. */
export const FIRST_DOCTORS = 4;
const FILTER_FROM = 3;

/** The clinic's doctors: four first, the rest on request, with speciality filters when they help. */
export function DoctorList({
  doctors,
  clinicReference,
  tel,
  today,
}: {
  doctors: CardDoctor[];
  clinicReference: string;
  tel: string | null;
  today: Weekday;
}) {
  const t = useTranslations("directory.clinic");
  const [speciality, setSpeciality] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const specialities = [...new Set(doctors.flatMap((d) => (d.speciality ? [d.speciality] : [])))];
  const filters = doctors.length > FILTER_FROM && specialities.length >= 2;
  const matching = speciality ? doctors.filter((d) => d.speciality === speciality) : doctors;
  const shown = all ? matching : matching.slice(0, FIRST_DOCTORS);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:gap-4">
      {filters && (
        <div role="group" aria-label={t("filterLabel")} className="flex flex-wrap gap-2">
          {[null, ...specialities].map((s) => (
            <button
              key={s ?? ""}
              type="button"
              aria-pressed={speciality === s}
              onClick={() => setSpeciality(s)}
              className={cn(
                "min-h-11 cursor-pointer rounded-full border px-4 text-sm font-semibold",
                speciality === s
                  ? "border-brand-blue bg-brand-blue text-white"
                  : "border-line bg-panel text-ink hover:border-brand-blue hover:text-brand-blue",
              )}
            >
              {s ?? t("all")}
            </button>
          ))}
        </div>
      )}
      <ul ref={list} className="grid grid-cols-[minmax(0,1fr)] gap-3 md:gap-4">
        {shown.map((d) => (
          <li key={d.reference}>
            <ClinicDoctorCard
              doctor={d}
              clinicReference={clinicReference}
              tel={tel}
              today={today}
            />
          </li>
        ))}
      </ul>
      {matching.length > shown.length && (
        <Button
          variant="outline"
          className="justify-self-center"
          onClick={() => {
            setAll(true);
            // The button goes away: keyboard focus moves to the first newly shown doctor.
            requestAnimationFrame(() =>
              list.current?.children[shown.length]?.querySelector("a")?.focus(),
            );
          }}
        >
          {t("showAll", { count: matching.length })}
        </Button>
      )}
    </div>
  );
}
